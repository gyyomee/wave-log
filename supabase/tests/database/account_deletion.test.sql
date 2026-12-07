-- LOCAL disposable database only. Everything, including Auth fixture deletion, rolls back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select lives_ok($$select public.assert_account_deletion_dependencies()$$,'Actual FK graph matches the reviewed deletion scope');
insert into auth.users(id) values ('09000000-0000-4000-8000-000000000001'),('09000000-0000-4000-8000-000000000002');
insert into public.surf_spots(id,user_id,name,country_code,timezone)
values ('09100000-0000-4000-8000-000000000001','09000000-0000-4000-8000-000000000001','Fixture A','KR','Asia/Seoul'),
('09100000-0000-4000-8000-000000000002','09000000-0000-4000-8000-000000000002','Fixture B','PH','Asia/Manila');
insert into public.surf_sessions(id,user_id,spot_id,started_at,ended_at,session_timezone,notes)
values ('09200000-0000-4000-8000-000000000001','09000000-0000-4000-8000-000000000001','09100000-0000-4000-8000-000000000001','2026-12-01T00:00Z','2026-12-01T01:00Z','Asia/Seoul','A notes'),
('09200000-0000-4000-8000-000000000002','09000000-0000-4000-8000-000000000002','09100000-0000-4000-8000-000000000002','2026-12-01T00:00Z','2026-12-01T01:00Z','Asia/Manila','B notes');
insert into public.surf_session_conditions(session_id,wind_speed,manual_fields,wetsuit,tide_cycle_label,condition_intervals,tide_events)
select id,10,array['wind_speed'],'4/3','조금',
'[{"id":"manual","started_at":"2026-12-01T00:00Z","ended_at":"2026-12-01T01:00Z","wave_height":1.1,"api_values":{},"manual_fields":["wave_height"]}]'::jsonb,
case when session_timezone='Asia/Manila' then '[]'::jsonb else jsonb_build_array(jsonb_build_object('id','tide','type','low','date','2026-12-01','time',case when session_timezone='Asia/Seoul' then '09:30' else '08:30' end,'timezone',session_timezone,'occurred_at','2026-12-01T00:30:00Z','source','manual')) end
from public.surf_sessions where id in ('09200000-0000-4000-8000-000000000001','09200000-0000-4000-8000-000000000002');
insert into public.surf_session_marine_samples(session_id,sampled_at,data_provider,data_model,data_source_type,requested_latitude,requested_longitude,spot_id,session_started_at,session_ended_at)
select id,started_at,'open-meteo','test-model','forecast',37,129,spot_id,started_at,ended_at from public.surf_sessions where id in ('09200000-0000-4000-8000-000000000001','09200000-0000-4000-8000-000000000002');
insert into public.user_equipment(user_id,equipment_type,name,is_active) values
('09000000-0000-4000-8000-000000000001','surfboard','A board',true),('09000000-0000-4000-8000-000000000002','wetsuit','B suit',false);
insert into public.user_preferences(user_id) values ('09000000-0000-4000-8000-000000000001'),('09000000-0000-4000-8000-000000000002');
create temporary table b_before as select jsonb_build_object(
 'spot',(select to_jsonb(s) from public.surf_spots s where id='09100000-0000-4000-8000-000000000002'),
 'session',(select to_jsonb(s) from public.surf_sessions s where id='09200000-0000-4000-8000-000000000002'),
 'condition',(select to_jsonb(s) from public.surf_session_conditions s where session_id='09200000-0000-4000-8000-000000000002'),
 'marine',(select to_jsonb(s) from public.surf_session_marine_samples s where session_id='09200000-0000-4000-8000-000000000002'),
 'equipment',(select to_jsonb(s) from public.user_equipment s where user_id='09000000-0000-4000-8000-000000000002'),
 'preferences',(select to_jsonb(s) from public.user_preferences s where user_id='09000000-0000-4000-8000-000000000002')) as data;
set local role authenticated;
select set_config('request.jwt.claim.sub','09000000-0000-4000-8000-000000000001',true);
select throws_ok($$select * from public.account_deletion_requests$$,'42501',null,'Client cannot read deletion checkpoints');
select throws_ok($$select public.account_deletion_step('09000000-0000-4000-8000-000000000002','456',now(),gen_random_uuid(),'begin')$$,'42501',null,'Client cannot target another user or start server deletion');
select is((select count(*) from public.surf_session_conditions c join public.surf_sessions s on s.id=c.session_id),1::bigint,'Export condition join respects RLS');
select is((select count(*) from public.surf_session_marine_samples c join public.surf_sessions s on s.id=c.session_id),1::bigint,'Export marine join respects RLS');
select is((select count(*) from public.user_equipment),1::bigint,'Export equipment is isolated');
reset role;
set local role anon;
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'42501',null,'Anonymous cannot inspect deletion dependencies');
select throws_ok($$select * from public.account_deletion_requests$$,'42501',null,'Anonymous cannot access checkpoint data');
reset role;
set local role service_role;
select is(public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:00Z','09300000-0000-4000-8000-000000000001','begin'),false,'First request has not unlinked');
select throws_ok($$select public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:00Z','09300000-0000-4000-8000-000000000002','begin')$$,'P0001','DELETION_BUSY','Concurrent attempts are blocked');
select throws_ok($$select public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:00Z','09300000-0000-4000-8000-000000000002','unlinked')$$,'P0001','DELETION_BUSY','Another attempt cannot mark unlink success');
select is(public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:00Z','09300000-0000-4000-8000-000000000001','unlinked'),true,'Successful unlink is checkpointed');
select is(public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:00Z','09300000-0000-4000-8000-000000000001','release'),true,'Failure releases lease but retains unlink checkpoint');
select is(public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:00Z','09300000-0000-4000-8000-000000000002','begin'),true,'Retry resumes known successful unlink');
select public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:00Z','09300000-0000-4000-8000-000000000002','release');
select is(public.account_deletion_step('09000000-0000-4000-8000-000000000001','123','2026-12-02T00:10Z','09300000-0000-4000-8000-000000000003','begin'),false,'New login cannot reuse a stale unlink checkpoint');
reset role;
savepoint storage_probe;
insert into storage.buckets(id,name) values('account-test-bucket','account-test-bucket');
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','STORAGE_REVIEW_REQUIRED','Any unreviewed Storage bucket blocks deletion');
rollback to storage_probe;
savepoint fk_probe;
create table public.unreviewed_dependency(id uuid references auth.users(id) on delete cascade);
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','SCHEMA_REVIEW_REQUIRED','Unexpected FK blocks rather than deleting additional data');
rollback to fk_probe;
savepoint orphan_probe;
create table public.unreviewed_owner(user_id uuid);
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','SCHEMA_REVIEW_REQUIRED','Unreviewed ownership without FK also blocks deletion');
rollback to orphan_probe;
savepoint altered_fk;
alter table public.surf_session_conditions drop constraint surf_session_conditions_session_id_fkey;
alter table public.surf_session_conditions add foreign key(session_id) references public.surf_sessions(id) on delete restrict;
select throws_ok($$select public.assert_account_deletion_dependencies()$$,'P0001','SCHEMA_REVIEW_REQUIRED','Changed cascade behavior is detected');
rollback to altered_fk;
select lives_ok($$delete from auth.users where id='09000000-0000-4000-8000-000000000001'$$,'Auth deletion cascades atomically despite spot NO ACTION FK');
select is((select count(*) from public.surf_spots where user_id='09000000-0000-4000-8000-000000000001'),0::bigint,'A spots removed');
select is((select count(*) from public.surf_sessions where user_id='09000000-0000-4000-8000-000000000001'),0::bigint,'A sessions removed');
select is((select count(*) from public.surf_session_conditions where session_id='09200000-0000-4000-8000-000000000001'),0::bigint,'A condition/timestamp/tide data removed');
select is((select count(*) from public.surf_session_marine_samples where session_id='09200000-0000-4000-8000-000000000001'),0::bigint,'A marine samples removed');
select is((select count(*) from public.user_equipment where user_id='09000000-0000-4000-8000-000000000001'),0::bigint,'A equipment removed');
select is((select count(*) from public.user_preferences where user_id='09000000-0000-4000-8000-000000000001'),0::bigint,'A preferences removed');
select is((select count(*) from public.account_deletion_requests where user_id='09000000-0000-4000-8000-000000000001'),0::bigint,'A checkpoint removed');
select is(jsonb_build_object(
 'spot',(select to_jsonb(s) from public.surf_spots s where id='09100000-0000-4000-8000-000000000002'),
 'session',(select to_jsonb(s) from public.surf_sessions s where id='09200000-0000-4000-8000-000000000002'),
 'condition',(select to_jsonb(s) from public.surf_session_conditions s where session_id='09200000-0000-4000-8000-000000000002'),
 'marine',(select to_jsonb(s) from public.surf_session_marine_samples s where session_id='09200000-0000-4000-8000-000000000002'),
 'equipment',(select to_jsonb(s) from public.user_equipment s where user_id='09000000-0000-4000-8000-000000000002'),
 'preferences',(select to_jsonb(s) from public.user_preferences s where user_id='09000000-0000-4000-8000-000000000002')),
 (select data from b_before),'Every B application row remains byte-for-byte equivalent');
select is((select count(*) from auth.users where id='09000000-0000-4000-8000-000000000002'),1::bigint,'B Auth account survives');
select * from finish();
rollback;
