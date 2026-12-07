-- Read-only production preflight, AFTER applying the account-deletion migration.
-- Run in SQL Editor as the project operator. No account IDs or journal values returned.
begin read only;
select n.nspname as schema_name,t.relname as table_name,c.conname,
       pg_get_constraintdef(c.oid) as definition,c.convalidated
from pg_constraint c join pg_class t on t.oid=c.conrelid
join pg_namespace n on n.oid=t.relnamespace
where c.contype='f' and (n.nspname='public' or c.confrelid='auth.users'::regclass)
order by 1,2,3;
select n.nspname,t.relname,pg_get_triggerdef(g.oid) from pg_trigger g
join pg_class t on t.oid=g.tgrelid join pg_namespace n on n.oid=t.relnamespace
where not g.tgisinternal and (n.nspname='public' or (n.nspname='auth' and t.relname='users'));
select count(*) as storage_bucket_count from storage.buckets;
select count(*) as storage_object_count from storage.objects;
select public.assert_account_deletion_dependencies();
rollback;
