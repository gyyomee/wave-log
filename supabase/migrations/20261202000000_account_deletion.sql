begin;
-- Server-only checkpoint: Kakao unlink and Auth deletion are separate services.
create table public.account_deletion_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  kakao_subject text not null check (kakao_subject ~ '^[0-9]+$'),
  sign_in_at timestamptz not null,
  unlink_completed boolean not null default false,
  lease_id uuid,
  lease_expires_at timestamptz,
  requested_at timestamptz not null default now()
);
alter table public.account_deletion_requests enable row level security;
revoke all on public.account_deletion_requests from public, anon, authenticated;
grant select, insert, update, delete on public.account_deletion_requests to service_role;

create function public.assert_account_deletion_dependencies()
returns void language plpgsql security definer set search_path='' as $$
begin
  -- No Storage feature is implemented. Never guess which files can be removed.
  if exists(select 1 from storage.buckets) then
    raise exception 'STORAGE_REVIEW_REQUIRED';
  end if;
  if exists (
    select 1 from information_schema.tables t
    where t.table_schema='public' and t.table_type='BASE TABLE'
    and t.table_name not in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','account_deletion_requests')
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
        or (nt.nspname='public' and t.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','account_deletion_requests'))
        or (ns.nspname='public' and s.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','account_deletion_requests'))
      )
    )
    (select * from expected except select * from actual)
    union all (select * from actual except select * from expected)
  ) then raise exception 'SCHEMA_REVIEW_REQUIRED'; end if;
end;
$$;

create function public.account_deletion_step(p_user_id uuid,p_subject text,p_sign_in_at timestamptz,p_attempt uuid,p_step text)
returns boolean language plpgsql security definer set search_path='' as $$
declare r public.account_deletion_requests;
begin
  if p_user_id is null or p_attempt is null or p_subject is null or p_subject !~ '^[0-9]+$' or p_sign_in_at is null
    then raise exception 'IDENTITY_REVIEW_REQUIRED'; end if;
  if p_step='begin' then
    perform public.assert_account_deletion_dependencies();
    insert into public.account_deletion_requests(user_id,kakao_subject,sign_in_at)
      values(p_user_id,p_subject,p_sign_in_at) on conflict(user_id) do nothing;
  end if;
  select * into r from public.account_deletion_requests where user_id=p_user_id for update;
  if not found or r.kakao_subject<>p_subject then raise exception 'IDENTITY_REVIEW_REQUIRED'; end if;
  if p_step='begin' then
    if r.lease_expires_at>clock_timestamp() then raise exception 'DELETION_BUSY'; end if;
    update public.account_deletion_requests
      set lease_id=p_attempt,lease_expires_at=clock_timestamp()+interval '2 minutes',
          unlink_completed=case when sign_in_at=p_sign_in_at then unlink_completed else false end,
          sign_in_at=p_sign_in_at
      where user_id=p_user_id returning * into r;
    return r.unlink_completed;
  end if;
  if r.lease_id is distinct from p_attempt or r.sign_in_at<>p_sign_in_at then raise exception 'DELETION_BUSY'; end if;
  if p_step='unlinked' then
    if r.lease_expires_at<=clock_timestamp() then raise exception 'DELETION_BUSY'; end if;
    update public.account_deletion_requests set unlink_completed=true where user_id=p_user_id;
    return true;
  elsif p_step='release' then
    update public.account_deletion_requests set lease_id=null,lease_expires_at=null where user_id=p_user_id;
    return r.unlink_completed;
  end if;
  raise exception 'INVALID_STEP';
end;
$$;
revoke all on function public.assert_account_deletion_dependencies() from public,anon,authenticated;
revoke all on function public.account_deletion_step(uuid,text,timestamptz,uuid,text) from public,anon,authenticated;
grant execute on function public.assert_account_deletion_dependencies() to service_role;
grant execute on function public.account_deletion_step(uuid,text,timestamptz,uuid,text) to service_role;
commit;
