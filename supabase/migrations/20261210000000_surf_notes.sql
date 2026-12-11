begin;

create table public.surf_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('goal','practice')),
  content text not null check (
    length(content) between 1 and 4000
    and content ~ U&'[^[:space:]\00A0\1680\2000-\200A\2028\2029\202F\205F\3000\FEFF]'
  ),
  is_completed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint surf_notes_goal_completion check (category='goal' or not is_completed)
);
create index surf_notes_owner_idx on public.surf_notes(user_id,id);
create trigger surf_notes_updated_at before update on public.surf_notes
for each row execute function public.wave_log_set_updated_at();

alter table public.surf_notes enable row level security;
revoke all on public.surf_notes from public, anon, authenticated;
grant select, delete on public.surf_notes to authenticated;
grant insert (user_id,category,content,is_completed) on public.surf_notes to authenticated;
grant update (category,content,is_completed) on public.surf_notes to authenticated;
grant all on public.surf_notes to service_role;
create policy notes_select on public.surf_notes for select to authenticated using ((select auth.uid())=user_id);
create policy notes_insert on public.surf_notes for insert to authenticated with check ((select auth.uid())=user_id);
create policy notes_update on public.surf_notes for update to authenticated
using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id);
create policy notes_delete on public.surf_notes for delete to authenticated using ((select auth.uid())=user_id);

-- Extend only the reviewed table/FK graph; unknown dependencies must still fail closed.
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
    and t.table_name not in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','account_deletion_requests')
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
        or (nt.nspname='public' and t.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','account_deletion_requests'))
        or (ns.nspname='public' and s.relname in ('surf_spots','surf_sessions','surf_session_conditions','surf_session_marine_samples','user_equipment','user_preferences','surf_notes','account_deletion_requests'))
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
