begin;

create table public.journal_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  payload jsonb not null check (jsonb_typeof(payload)='object' and jsonb_typeof(payload->'form') is not distinct from 'object' and octet_length(payload::text)<=262144),
  revision integer not null default 1,
  updated_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null default clock_timestamp()+interval '168 hours'
);
create index journal_drafts_expiry_idx on public.journal_drafts(expires_at);
create index journal_drafts_owner_idx on public.journal_drafts(user_id,updated_at desc,id);
alter table public.journal_drafts enable row level security;
revoke all on public.journal_drafts from public,anon,authenticated;
grant select,delete on public.journal_drafts to authenticated;
grant insert(user_id,payload),update(payload) on public.journal_drafts to authenticated;
create policy journal_drafts_read on public.journal_drafts for select to authenticated
  using (user_id=(select auth.uid()) and expires_at>clock_timestamp());
create policy journal_drafts_insert on public.journal_drafts for insert to authenticated
  with check (user_id=(select auth.uid()));
create policy journal_drafts_update on public.journal_drafts for update to authenticated
  using (user_id=(select auth.uid()) and expires_at>clock_timestamp())
  with check (user_id=(select auth.uid()) and expires_at>clock_timestamp());
create policy journal_drafts_delete on public.journal_drafts for delete to authenticated
  using (user_id=(select auth.uid()) and expires_at>clock_timestamp());

create function public.stamp_journal_draft()
returns trigger language plpgsql set search_path='' as $$
declare stamp timestamptz;
begin
  stamp:=clock_timestamp();
  if tg_op='UPDATE' then
    if old.expires_at<=stamp and current_user in ('authenticated','anon') then
      raise exception using errcode='PWL04',message='Draft unavailable';
    end if;
    -- Privileged maintenance/testing can change timestamps without payload writes.
    if new.payload=old.payload then return new; end if;
    new.revision:=old.revision+1;
  end if;
  new.updated_at:=stamp;
  new.expires_at:=stamp+interval '168 hours';
  return new;
end;
$$;
revoke all on function public.stamp_journal_draft() from public,anon,authenticated;
create trigger journal_drafts_stamp before insert or update on public.journal_drafts
  for each row execute function public.stamp_journal_draft();

create function public.list_journal_drafts()
returns jsonb language sql security invoker set search_path='' as $$
  select jsonb_build_object('server_now',clock_timestamp(),'drafts',coalesce(jsonb_agg(
    jsonb_build_object('id',d.id,'revision',d.revision,'expires_at',d.expires_at,
      'name',d.payload->>'name','date',d.payload->'form'->>'date') order by d.updated_at desc,d.id),'[]'::jsonb))
  from public.journal_drafts d where d.user_id=auth.uid();
$$;

create function public.open_journal_draft(p_id uuid)
returns jsonb language sql security invoker set search_path='' as $$
  select to_jsonb(d)||jsonb_build_object('server_now',clock_timestamp())
  from public.journal_drafts d where d.user_id=auth.uid() and d.id=p_id;
$$;

create function public.save_journal_draft(p_id uuid,p_revision integer,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare owner_id uuid:=auth.uid(); d public.journal_drafts;
begin
  if owner_id is null then raise exception using errcode='42501',message='Authentication required'; end if;
  if p_id is null then
    if p_revision is not null then raise exception using errcode='22023',message='Invalid draft creation'; end if;
    insert into public.journal_drafts(user_id,payload) values(owner_id,p_payload) returning * into strict d;
  else
    select * into d from public.journal_drafts where id=p_id and user_id=owner_id for update;
    if not found or d.expires_at<=clock_timestamp() then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
    if d.revision is distinct from p_revision then raise exception using errcode='PWL05',message='Draft changed'; end if;
    if d.payload is distinct from p_payload then
      update public.journal_drafts set payload=p_payload where id=p_id and user_id=owner_id returning * into strict d;
    end if;
  end if;
  return jsonb_build_object('id',d.id,'revision',d.revision,'expires_at',d.expires_at,'server_now',clock_timestamp());
end;
$$;

create function public.finalize_journal_draft(p_draft_id uuid,p_draft_revision integer,p_request_id uuid,p_session_id uuid,p_create boolean,
  p_session jsonb,p_conditions jsonb,p_spot jsonb,p_board text,p_wetsuit text)
returns jsonb language plpgsql security invoker set search_path='' as $$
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
  delete from public.journal_drafts where id=p_draft_id and user_id=owner_id;
  if not found then raise exception using errcode='PWL04',message='Draft unavailable'; end if;
  return saved;
end;
$$;

revoke all on function public.list_journal_drafts(),public.open_journal_draft(uuid),public.save_journal_draft(uuid,integer,jsonb),
  public.finalize_journal_draft(uuid,integer,uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.list_journal_drafts(),public.open_journal_draft(uuid),public.save_journal_draft(uuid,integer,jsonb),
  public.finalize_journal_draft(uuid,integer,uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text) to authenticated;

create function public.cleanup_expired_journal_drafts()
returns bigint language sql security invoker set search_path='' as $$
  with removed as (delete from public.journal_drafts where expires_at<=statement_timestamp() returning 1)
  select count(*) from removed;
$$;
revoke all on function public.cleanup_expired_journal_drafts() from public,anon,authenticated;

do $$
begin
  if exists(select 1 from pg_available_extensions where name='pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('wave-log-expired-journal-drafts','0 * * * *','select public.cleanup_expired_journal_drafts();');
  else
    raise notice 'pg_cron unavailable: drafts expire immediately; physical cleanup needs a DBA job.';
  end if;
exception when insufficient_privilege or feature_not_supported or object_not_in_prerequisite_state then
  raise notice 'Cron setup unavailable: configure manual or administrator cleanup.';
end;
$$;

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
    and t.table_name not in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','journal_drafts','account_deletion_requests')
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
        or (nt.nspname='public' and t.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','journal_drafts','account_deletion_requests'))
        or (ns.nspname='public' and s.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','journal_mutation_receipts','journal_drafts','account_deletion_requests'))
      )
    )
    (select * from expected except select * from actual)
    union all (select * from actual except select * from expected)
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
end;
$$;

revoke all on function public.assert_account_deletion_dependencies() from public,anon,authenticated;
grant execute on function public.assert_account_deletion_dependencies() to service_role;
commit;
