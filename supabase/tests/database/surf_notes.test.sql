-- Isolated/local DB only. All fixtures and cascade probes are rolled back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select lives_ok($$select public.assert_account_deletion_dependencies()$$,'Reviewed notes FK passes deletion audit');
select ok((select relrowsecurity from pg_class where oid='public.surf_notes'::regclass),'Notes RLS enabled');
insert into auth.users(id) values ('10300000-0000-4000-8000-000000000001'),('10300000-0000-4000-8000-000000000002');
insert into public.surf_notes(id,user_id,category,content) values
('10310000-0000-4000-8000-000000000001','10300000-0000-4000-8000-000000000001','goal',E'A goal\nsecond line'),
('10310000-0000-4000-8000-000000000002','10300000-0000-4000-8000-000000000002','practice',E'B private\nkeep exact');
create temporary table notes_b_before as select to_jsonb(n) as data from public.surf_notes n where user_id='10300000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','10300000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"sub":"10300000-0000-4000-8000-000000000001","role":"authenticated"}',true);
select is((select count(*) from public.surf_notes),1::bigint,'A reads only own notes');
select lives_ok($$insert into public.surf_notes(user_id,category,content) values (auth.uid(),'practice',E'Practice\nfeedback')$$,'A creates own multiline practice note');
select is((select content from public.surf_notes where category='practice'),E'Practice\nfeedback','Line breaks stored exactly');
select lives_ok($$update public.surf_notes set content=E'Edited\ncontent' where category='goal'$$,'A edits own content');
select lives_ok($$update public.surf_notes set is_completed=true where category='goal'$$,'Goal completion allowed');
select is((select is_completed from public.surf_notes where category='goal'),true,'Completed goal remains readable');
select lives_ok($$update public.surf_notes set is_completed=false where category='goal'$$,'Goal can be reactivated');
select is((select is_completed from public.surf_notes where category='goal'),false,'Goal active again');
select lives_ok($$update public.surf_notes set is_completed=true where category='practice'$$,'Practice completion allowed');
select is((select is_completed from public.surf_notes where category='practice'),true,'Completed practice remains readable');
select lives_ok($$update public.surf_notes set content='Edited completed practice' where category='practice'$$,'Completed practice content can be edited');
select is((select is_completed from public.surf_notes where category='practice'),true,'Content edit preserves practice completion');
select lives_ok($$update public.surf_notes set is_completed=false where category='practice'$$,'Practice can be reactivated');
select is((select is_completed from public.surf_notes where category='practice'),false,'Practice active again');
select throws_ok($$insert into public.surf_notes(user_id,category,content) values(auth.uid(),'feedback','invalid')$$,'23514',null,'Only two categories allowed');
select throws_ok($$insert into public.surf_notes(user_id,category,content) values(auth.uid(),'goal','')$$,'23514',null,'Empty content rejected');
select throws_ok($$insert into public.surf_notes(user_id,category,content) values(auth.uid(),'goal',E' \t\n')$$,'23514',null,'Whitespace content rejected');
select throws_ok($$insert into public.surf_notes(user_id,category,content) values(auth.uid(),'goal',chr(160)||chr(12288)||chr(65279))$$,'23514',null,'Unicode whitespace-only content rejected');
select throws_ok($$insert into public.surf_notes(user_id,category,content) values(auth.uid(),'goal',repeat('a',4001))$$,'23514',null,'Content length limited');
select lives_ok($$insert into public.surf_notes(user_id,category,content) values(auth.uid(),'goal',repeat('가',4000))$$,'Content limit accepts 4000 characters');
select throws_ok($$insert into public.surf_notes(user_id,category,content) values('10300000-0000-4000-8000-000000000002','goal','forged')$$,'42501',null,'Cannot create for B');
select throws_ok($$update public.surf_notes set user_id='10300000-0000-4000-8000-000000000002'$$,'42501',null,'Ownership cannot be modified');
select throws_ok($$update public.surf_notes set created_at=now()-interval '1 year'$$,'42501',null,'Creation time is server managed');
with changed as (update public.surf_notes set content='forged' where id='10310000-0000-4000-8000-000000000002' returning *)
select is(count(*),0::bigint,'Cannot edit B by known UUID') from changed;
with changed as (delete from public.surf_notes where id='10310000-0000-4000-8000-000000000002' returning *)
select is(count(*),0::bigint,'Cannot delete B by known UUID') from changed;
with changed as (update public.surf_notes set is_completed=true where id='10310000-0000-4000-8000-000000000002' returning *)
select is(count(*),0::bigint,'Cannot complete B practice note') from changed;
with changed as (delete from public.surf_notes where category='practice' returning *)
select is(count(*),1::bigint,'Can delete own note') from changed;
reset role;
insert into public.surf_notes(id,user_id,category,content,is_completed) values
('10310000-0000-4000-8000-000000000003','10300000-0000-4000-8000-000000000001','goal','Completed disposable goal',true),
('10310000-0000-4000-8000-000000000004','10300000-0000-4000-8000-000000000001','goal','Active disposable goal',false);
set local role authenticated;
with changed as (delete from public.surf_notes where user_id=auth.uid() and id='10310000-0000-4000-8000-000000000003' returning id)
select is(array_agg(id::text),array['10310000-0000-4000-8000-000000000003'],'Delete returns exactly the completed goal ID') from changed;
with changed as (delete from public.surf_notes where user_id=auth.uid() and id='10310000-0000-4000-8000-000000000004' returning id)
select is(array_agg(id::text),array['10310000-0000-4000-8000-000000000004'],'Delete returns exactly the active goal ID') from changed;
with changed as (delete from public.surf_notes where user_id=auth.uid() and id='10310000-0000-4000-8000-000000000004' returning id)
select is(count(*),0::bigint,'Repeat delete affects zero rows') from changed;
select is((select count(*) from public.surf_notes where id in ('10310000-0000-4000-8000-000000000003','10310000-0000-4000-8000-000000000004')),0::bigint,'Both deleted goal IDs stay absent on reread');
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'42501',null,'Client cannot call deletion audit');
reset role;
set local role anon;
select set_config('request.jwt.claim.sub','',true);
select set_config('request.jwt.claims','{"role":"anon"}',true);
select throws_ok($$select * from public.surf_notes$$,'42501',null,'Anonymous read denied');
select throws_ok($$insert into public.surf_notes(user_id,category,content) values('10300000-0000-4000-8000-000000000001','goal','anonymous')$$,'42501',null,'Anonymous create denied');
select throws_ok($$update public.surf_notes set content='anonymous'$$,'42501',null,'Anonymous update denied');
select throws_ok($$delete from public.surf_notes$$,'42501',null,'Anonymous delete denied');
reset role;
set local role authenticated;
select is((select count(*) from public.surf_notes),0::bigint,'Authenticated role without a user sees no notes');
reset role;
update public.surf_notes set updated_at='2000-01-01' where id='10310000-0000-4000-8000-000000000001';
select ok((select updated_at>'2000-01-02' from public.surf_notes where id='10310000-0000-4000-8000-000000000001'),'Timestamp trigger stamps updates');
savepoint changed_notes_fk;
alter table public.surf_notes drop constraint surf_notes_user_id_fkey;
alter table public.surf_notes add foreign key(user_id) references auth.users(id) on delete restrict;
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','SCHEMA_REVIEW_REQUIRED','Changed notes FK blocks deletion');
rollback to changed_notes_fk;
savepoint missing_notes_fk;
alter table public.surf_notes drop constraint surf_notes_user_id_fkey;
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','SCHEMA_REVIEW_REQUIRED','Missing notes FK blocks deletion');
rollback to missing_notes_fk;
savepoint trigger_probe;
create function public.test_notes_delete_trigger() returns trigger language plpgsql as $$begin return old; end$$;
create trigger unreviewed_delete before delete on public.surf_notes for each row execute function public.test_notes_delete_trigger();
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','SCHEMA_REVIEW_REQUIRED','Unexpected delete trigger still blocks');
rollback to trigger_probe;
savepoint extra_fk;
create schema note_test_extra;
create table note_test_extra.links(note_id uuid references public.surf_notes(id) on delete cascade);
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','SCHEMA_REVIEW_REQUIRED','Unexpected incoming notes FK blocks');
rollback to extra_fk;
select lives_ok($$select public.assert_account_deletion_dependencies()$$,'Audit passes again after probes rollback');
select lives_ok($$delete from auth.users where id='10300000-0000-4000-8000-000000000001'$$,'Isolated Auth fixture deletion cascades to notes');
select is((select count(*) from public.surf_notes where user_id='10300000-0000-4000-8000-000000000001'),0::bigint,'A notes removed by owner cascade');
select is((select to_jsonb(n) from public.surf_notes n where user_id='10300000-0000-4000-8000-000000000002'),(select data from notes_b_before),'B note unchanged byte for byte');
select is((select count(*) from auth.users where id='10300000-0000-4000-8000-000000000002'),1::bigint,'B account survives');
select * from finish();
rollback;
