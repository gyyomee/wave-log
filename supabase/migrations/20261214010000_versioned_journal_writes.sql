begin;

alter table public.surf_sessions add column revision integer not null default 1 check (revision>0);
revoke insert, update, delete on public.surf_sessions,public.surf_session_conditions,public.surf_session_marine_samples
  from public,anon,authenticated;
revoke execute on function public.replace_session_marine(uuid,jsonb) from public,anon,authenticated;
revoke insert on public.journal_mutation_receipts from public,anon,authenticated;

-- Preserve the original transaction and receipt fingerprint for legacy saves.
alter function public.save_surf_journal(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text) rename to wave_log_apply_journal;
revoke all on function public.wave_log_apply_journal(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text) from public,anon,authenticated;

create function public.save_surf_journal_v2(p_request_id uuid,p_session_id uuid,p_create boolean,p_session jsonb,
  p_conditions jsonb,p_spot jsonb,p_board text,p_wetsuit text,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); previous public.journal_mutation_receipts; current_revision integer; response jsonb; saved public.surf_sessions;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_request_id is null or p_session_id is null or p_create is null or jsonb_typeof(p_session) is distinct from 'object'
    or p_session ? '_expected_revision' or (p_create and p_expected_revision is not null) then
    raise exception using errcode='22023',message='Invalid journal request';
  end if;
  if not p_create and p_expected_revision is not null then
    p_session:=p_session||jsonb_build_object('_expected_revision',p_expected_revision);
  end if;
  -- Serialize edit, delete and replay of a live journal. Check the receipt
  -- after taking the lock so a competing successful retry can be confirmed.
  select revision into current_revision from public.surf_sessions where id=p_session_id and user_id=owner_id for update;
  select * into previous from public.journal_mutation_receipts where user_id=owner_id and request_id=p_request_id;
  if found then
    if previous.session_id<>p_session_id or previous.fingerprint<>
      sha256(convert_to(jsonb_build_array(p_session_id,p_create,p_session,p_conditions,p_spot,p_board,p_wetsuit)::text,'UTF8')) then
      raise exception using errcode='PWL01',message='Journal request conflict';
    end if;
    if current_revision is null and not exists(select 1 from public.surf_sessions where id=p_session_id and user_id=owner_id) then
      return jsonb_build_object('request_id',p_request_id,'session_id',p_session_id,'replayed',true,'deleted',true);
    end if;
  elsif not p_create then
    if p_expected_revision is null then raise exception using errcode='PWL07',message='Reload to edit journals'; end if;
    if current_revision is null then raise exception using errcode='PWL02',message='Journal unavailable'; end if;
    if current_revision<>p_expected_revision then raise exception using errcode='PWL06',message='Journal changed'; end if;
  end if;
  response:=public.wave_log_apply_journal(p_request_id,p_session_id,p_create,p_session,p_conditions,p_spot,p_board,p_wetsuit);
  if not p_create and not (response->>'replayed')::boolean then
    update public.surf_sessions set revision=revision+1 where id=p_session_id and user_id=owner_id returning * into strict saved;
    response:=jsonb_set(response,'{session}',to_jsonb(saved));
  end if;
  return response;
end;
$$;

create function public.save_surf_journal(p_request_id uuid,p_session_id uuid,p_create boolean,p_session jsonb,
  p_conditions jsonb,p_spot jsonb,p_board text,p_wetsuit text)
returns jsonb language sql security invoker set search_path='' as $$
  select public.save_surf_journal_v2(p_request_id,p_session_id,p_create,p_session,p_conditions,p_spot,p_board,p_wetsuit,null);
$$;

create function public.delete_surf_journal(p_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); current_revision integer;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_id is null or p_revision is null then raise exception using errcode='PWL07',message='Reload to delete journals'; end if;
  select revision into current_revision from public.surf_sessions where id=p_id and user_id=owner_id for update;
  if not found then return jsonb_build_object('id',p_id,'outcome','absent'); end if;
  if current_revision<>p_revision then raise exception using errcode='PWL06',message='Journal changed'; end if;
  delete from public.surf_sessions where id=p_id and user_id=owner_id;
  return jsonb_build_object('id',p_id,'outcome','deleted');
end;
$$;

create table public.journal_draft_create_receipts(
  user_id uuid not null references auth.users(id) on delete cascade,
  creation_id uuid not null,
  draft_id uuid not null,
  fingerprint bytea not null check(octet_length(fingerprint)=32),
  primary key(user_id,creation_id)
);
alter table public.journal_draft_create_receipts enable row level security;
revoke all on public.journal_draft_create_receipts from public,anon,authenticated;
revoke insert(user_id,payload), update(payload,expected_revision) on public.journal_drafts from public,anon,authenticated;
revoke insert,update,delete on public.journal_drafts from public,anon,authenticated;
drop trigger journal_drafts_revision on public.journal_drafts;
drop function public.check_journal_draft_revision();
alter table public.journal_drafts drop column expected_revision;

create function public.create_journal_draft(p_creation_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); new_id uuid:=gen_random_uuid(); digest bytea;
  receipt public.journal_draft_create_receipts; d public.journal_drafts;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_creation_id is null or p_payload is null then raise exception using errcode='22023',message='Invalid draft creation'; end if;
  digest:=sha256(convert_to(p_payload::text,'UTF8'));
  insert into public.journal_draft_create_receipts(user_id,creation_id,draft_id,fingerprint)
    values(owner_id,p_creation_id,new_id,digest) on conflict (user_id,creation_id) do nothing;
  if found then
    insert into public.journal_drafts(id,user_id,payload) values(new_id,owner_id,p_payload) returning * into strict d;
  else
    select * into strict receipt from public.journal_draft_create_receipts where user_id=owner_id and creation_id=p_creation_id;
    if receipt.fingerprint<>digest then raise exception using errcode='PWL01',message='Draft creation request conflict'; end if;
    select * into d from public.journal_drafts where id=receipt.draft_id and user_id=owner_id for update;
    if not found or d.expires_at<=clock_timestamp() then
      return jsonb_build_object('id',receipt.draft_id,'closed',true);
    end if;
  end if;
  return jsonb_build_object('id',d.id,'revision',d.revision,'expires_at',d.expires_at,'server_now',clock_timestamp());
end;
$$;

create or replace function public.save_journal_draft(p_id uuid,p_revision integer,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); d public.journal_drafts;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_id is null then raise exception using errcode='PWL07',message='Reload to create cloud drafts'; end if;
  select * into d from public.journal_drafts where id=p_id and user_id=owner_id for update;
  if not found or d.expires_at<=clock_timestamp() then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
  if d.revision is distinct from p_revision then raise exception using errcode='PWL05',message='Draft changed'; end if;
  if d.payload is distinct from p_payload then
    update public.journal_drafts set payload=p_payload where id=p_id and user_id=owner_id and expires_at>clock_timestamp() returning * into d;
    if not found then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
  end if;
  return jsonb_build_object('id',d.id,'revision',d.revision,'expires_at',d.expires_at,'server_now',clock_timestamp());
end;
$$;

create function public.delete_journal_draft(p_id uuid,p_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); d public.journal_drafts;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_id is null or p_revision is null then raise exception using errcode='PWL07',message='Reload to delete cloud drafts'; end if;
  select * into d from public.journal_drafts where id=p_id and user_id=owner_id for update;
  if not found or d.expires_at<=clock_timestamp() then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
  if d.revision<>p_revision then raise exception using errcode='PWL05',message='Draft changed'; end if;
  delete from public.journal_drafts where id=p_id and user_id=owner_id and expires_at>clock_timestamp();
  if not found then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
  return jsonb_build_object('id',p_id);
end;
$$;

create or replace function public.finalize_journal_draft(p_draft_id uuid,p_draft_revision integer,p_request_id uuid,p_session_id uuid,p_create boolean,
  p_session jsonb,p_conditions jsonb,p_spot jsonb,p_board text,p_wetsuit text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare owner_id uuid:=auth.uid(); d public.journal_drafts; saved jsonb;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_create is distinct from true or p_draft_id is null or p_session_id is distinct from p_draft_id then
    raise exception using errcode='22023',message='Invalid draft finalization';
  end if;
  select * into d from public.journal_drafts where id=p_draft_id and user_id=owner_id for update;
  if d.id is null or d.expires_at<=clock_timestamp() then
    -- An already committed receipt may be confirmed even after draft expiry/cleanup.
    -- The original save RPC verifies the stored request fingerprint before replay.
    if not exists(select 1 from public.journal_mutation_receipts
      where user_id=owner_id and request_id=p_request_id and session_id=p_draft_id) then
      raise exception using errcode='PWL04',message='Draft unavailable';
    end if;
    return public.save_surf_journal(p_request_id,p_session_id,p_create,p_session,p_conditions,p_spot,p_board,p_wetsuit);
  end if;
  if d.revision is distinct from p_draft_revision then raise exception using errcode='PWL05',message='Draft changed'; end if;
  saved:=public.save_surf_journal(p_request_id,p_session_id,p_create,p_session,p_conditions,p_spot,p_board,p_wetsuit);
  delete from public.journal_drafts where id=p_draft_id and user_id=owner_id and expires_at>clock_timestamp();
  if not found then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
  return saved;
end;
$$;

revoke all on function public.save_surf_journal_v2(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text,integer),
  public.save_surf_journal(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text),public.delete_surf_journal(uuid,integer),
  public.create_journal_draft(uuid,jsonb),public.delete_journal_draft(uuid,integer) from public,anon,authenticated;
grant execute on function public.save_surf_journal_v2(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text,integer),
  public.save_surf_journal(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text),public.delete_surf_journal(uuid,integer),
  public.create_journal_draft(uuid,jsonb),public.delete_journal_draft(uuid,integer) to authenticated;

create or replace function public.assert_account_deletion_dependencies()
returns void language plpgsql security definer set search_path='' as $$
begin
  -- No Storage feature is implemented. Never guess which files can be removed.
  if exists(select 1 from storage.buckets) then
    raise exception 'STORAGE_REVIEW_REQUIRED';
  end if;
  if exists (
    select 1 from information_schema.tables t
    where t.table_schema='public' and t.table_type='BASE TABLE'
    and t.table_name not in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','journal_drafts','journal_draft_create_receipts','account_deletion_requests')
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
  if exists (
    select 1 from pg_catalog.pg_trigger t join pg_catalog.pg_class c on c.oid=t.tgrelid
    join pg_catalog.pg_namespace n on n.oid=c.relnamespace
    where not t.tgisinternal and t.tgenabled<>'D' and (t.tgtype::int & 8)<>0
      and (n.nspname='public' or (n.nspname='auth' and c.relname='users'))
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
  if exists (
    with expected(src,cols,dst,refs,action) as (values
      ('public.surf_spots',array['user_id'],'auth.users',array['id'],'c'),
      ('public.surf_sessions',array['user_id'],'auth.users',array['id'],'c'),
      ('public.surf_sessions',array['spot_id','user_id'],'public.surf_spots',array['id','user_id'],'a'),
      ('public.surf_session_conditions',array['session_id'],'public.surf_sessions',array['id'],'c'),
      ('public.surf_session_marine_samples',array['session_id'],'public.surf_sessions',array['id'],'c'),
      ('public.user_equipment',array['user_id'],'auth.users',array['id'],'c'),
      ('public.user_preferences',array['user_id'],'auth.users',array['id'],'c'),
      ('public.surf_notes',array['user_id'],'auth.users',array['id'],'c'),
      ('public.journal_mutation_receipts',array['user_id'],'auth.users',array['id'],'c'),
      ('public.journal_drafts',array['user_id'],'auth.users',array['id'],'c'),
      ('public.journal_draft_create_receipts',array['user_id'],'auth.users',array['id'],'c'),
      ('public.account_deletion_requests',array['user_id'],'auth.users',array['id'],'c')
    ), actual as (
      select ns.nspname||'.'||s.relname src,
        array(select a.attname::text from unnest(c.conkey) with ordinality k(n,o) join pg_catalog.pg_attribute a on a.attrelid=c.conrelid and a.attnum=k.n order by k.o) cols,
        nt.nspname||'.'||t.relname dst,
        array(select a.attname::text from unnest(c.confkey) with ordinality k(n,o) join pg_catalog.pg_attribute a on a.attrelid=c.confrelid and a.attnum=k.n order by k.o) refs,
        case when c.convalidated then c.confdeltype::text else 'unvalidated' end action
      from pg_catalog.pg_constraint c join pg_catalog.pg_class s on s.oid=c.conrelid
      join pg_catalog.pg_namespace ns on ns.oid=s.relnamespace
      join pg_catalog.pg_class t on t.oid=c.confrelid join pg_catalog.pg_namespace nt on nt.oid=t.relnamespace
      where c.contype='f' and (
        (nt.nspname='auth' and t.relname='users' and ns.nspname not in ('auth','storage'))
        or (nt.nspname='public' and t.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','journal_drafts','journal_draft_create_receipts','account_deletion_requests'))
        or (ns.nspname='public' and s.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','journal_drafts','journal_draft_create_receipts','account_deletion_requests'))
      )
    )
    (select * from expected except select * from actual)
    union all (select * from actual except select * from expected)
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
end;
$$;

revoke all on function public.assert_account_deletion_dependencies() from public,anon,authenticated;
grant execute on function public.assert_account_deletion_dependencies() to service_role;

notify pgrst, 'reload schema';
commit;
