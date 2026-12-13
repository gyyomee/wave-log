begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();

insert into auth.users(id) values ('13130000-0000-4000-8000-000000000001'),('13130000-0000-4000-8000-000000000002');
insert into public.surf_spots(id,user_id,name,timezone) values
('13130000-0000-4000-8001-000000000001','13130000-0000-4000-8000-000000000001','A Beach','Asia/Seoul'),
('13130000-0000-4000-8001-000000000002','13130000-0000-4000-8000-000000000002','B Beach','Asia/Seoul');

create function pg_temp.journal(request_no int,record_no int,create_it boolean,note text,env jsonb,
  board text default null,spot_no int default 1,spot_op jsonb default null)
returns jsonb language sql as $$
  select public.save_surf_journal(
    ('13130000-0000-4000-8002-'||lpad(request_no::text,12,'0'))::uuid,
    ('13130000-0000-4000-8003-'||lpad(record_no::text,12,'0'))::uuid,
    create_it,
    jsonb_build_object('spot_id',('13130000-0000-4000-8001-'||lpad(spot_no::text,12,'0'))::uuid,
      'started_at','2026-12-13T09:00:00+09:00','ended_at','2026-12-13T10:00:00+09:00',
      'session_timezone','Asia/Seoul','notes',note,'board_name',board,
      'overall_rating',null,'wave_rating',4,'crowd_level',null),
    env,spot_op,board,null)
$$;

set local role anon;
select throws_ok($$select pg_temp.journal(1,1,true,'forbidden',null)$$,'42501',null,'Anonymous RPC denied');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','13130000-0000-4000-8000-000000000001',true);
select is(pg_temp.journal(1,1,true,'first','{"wave_height":1,"manual_fields":["wave_height"]}', 'Board')->>'replayed','false','New save confirms writes');
select is((select notes from surf_sessions where id='13130000-0000-4000-8003-000000000001'),'first','Session persisted');
select is((select wave_height from surf_session_conditions where session_id='13130000-0000-4000-8003-000000000001'),1::numeric,'Manual conditions persisted');
select is((select count(*) from user_equipment where name='Board'),1::bigint,'Gear registered');
select is(pg_temp.journal(1,1,true,'first','{"manual_fields":["wave_height"],"wave_height":1}', 'Board')->>'replayed','true','Lost response retry is read-only and stable across JSON key order');
select throws_ok($$select pg_temp.journal(1,1,true,'changed',null)$$,'PWL01',null,'Same request cannot replace payload');
select throws_ok($$select pg_temp.journal(8,1,true,'collision',null)$$,'23505',null,'A different request cannot overwrite an existing session');
select throws_ok($$select pg_temp.journal(2,2,true,'bad','{"wave_height":1000}',null,3,'{"action":"create","values":{"name":"Temporary","timezone":"Asia/Seoul"}}')$$,'23514',null,'Invalid child rolls back new session and spot');
select is((select count(*) from surf_sessions),1::bigint,'No partial session');
select is((select count(*) from surf_spots),1::bigint,'No partial spot');
select is((select count(*) from journal_mutation_receipts),1::bigint,'Failed request leaves no receipt');
select throws_ok($$select pg_temp.journal(3,1,false,'bad edit','{"wave_height":-1}')$$,'23514',null,'Invalid edit rolls back parent');
select is((select notes from surf_sessions),'first','Old note preserved after failed edit');
select is((select wave_height from surf_session_conditions),1::numeric,'Old wave height preserved after failed edit');
select throws_ok($$select pg_temp.journal(3,1,false,'bad equipment','{"wave_height":3}',repeat('a',201))$$,'23514',null,'Equipment failure rolls back both writes');
select is((select notes from surf_sessions),'first','Equipment failure preserves old note');
select is((select wave_height from surf_session_conditions),1::numeric,'Equipment failure preserves environment');
select is(pg_temp.journal(4,1,false,'valid edit',null)->>'replayed','false','Optional absent environment permits edit');
select is((select wave_height from surf_session_conditions),1::numeric,'Omitting entire environment preserves saved manual data');
select is(pg_temp.journal(5,1,false,'partial environmental patch','{"wave_period":9}')->'conditions'->>'wave_height','1','A missing field in a patch is not cleared');
select is(pg_temp.journal(6,2,true,'separate session',null)->>'replayed','false','Same date and spot with new ID is an intentional second session');
select is((select count(*) from surf_session_conditions),1::bigint,'Optional unknown environment is not fabricated');

select set_config('request.jwt.claim.sub','13130000-0000-4000-8000-000000000002',true);
select is((select count(*) from journal_mutation_receipts),0::bigint,'Foreign receipts are invisible');
select throws_ok($$select pg_temp.journal(11,1,false,'foreign edit',null,null,2)$$,'PWL02',null,'Foreign session not editable');
select throws_ok($$select pg_temp.journal(11,3,true,'foreign spot',null)$$,'PWL02',null,'Foreign spot cannot be used');
select set_config('request.jwt.claim.sub','13130000-0000-4000-8000-000000000001',true);
with deleted as (delete from surf_sessions where id='13130000-0000-4000-8003-000000000001' returning id)
select is(count(*),1::bigint,'Actual delete affects exactly one owned session') from deleted;
select is((select count(*) from surf_session_conditions),0::bigint,'Existing deletion cascade removes the environment');
select throws_ok($$select pg_temp.journal(1,1,true,'first','{"wave_height":1,"manual_fields":["wave_height"]}', 'Board')$$,'PWL02',null,'Late replay cannot resurrect deleted record');
reset role;
select lives_ok($$select public.assert_account_deletion_dependencies()$$,'Revised account-deletion dependency audit passes');
delete from auth.users where id='13130000-0000-4000-8000-000000000001';
select is((select count(*) from journal_mutation_receipts where user_id='13130000-0000-4000-8000-000000000001'),0::bigint,'Receipts cascade with owner');
select * from finish();
rollback;
