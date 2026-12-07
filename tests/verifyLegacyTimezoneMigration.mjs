// Local pre-migration database only. Original fixtures and DDL always roll back.
import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
const args=['exec','-i','supabase_db_wave-log','psql','-X','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1']
const run=sql=>spawnSync('docker',args,{input:sql,encoding:'utf8'})
const history=run('select version from supabase_migrations.schema_migrations;')
if(history.status)throw new Error(history.stderr)
const applied=new Set(history.stdout.trim().split('\n'))
if(applied.has('20261128000000'))throw new Error('Use a disposable local database before the international migration; this test never resets a database.')
const migrationFiles=fs.readdirSync('supabase/migrations').filter(n=>/^\d+_.*\.sql$/.test(n)&&!applied.has(n.split('_')[0])).sort()
const fixture=`
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000093');
insert into public.surf_spots(id,user_id,name,country,latitude,longitude) values
('10000000-0000-4000-8000-000000000093','00000000-0000-4000-8000-000000000093','Legacy Korea','KR',36,126),
('10000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-000000000093','Unknown legacy','PH',15,121);
insert into public.surf_sessions(id,user_id,spot_id,started_at,ended_at,board_name,notes) select
case when id='10000000-0000-4000-8000-000000000093' then '20000000-0000-4000-8000-000000000093'::uuid else '20000000-0000-4000-8000-000000000094'::uuid end,user_id,id,
'2026-11-28T15:01:12.345Z','2026-11-28T17:02:13.456Z','Original board','Original notes' from surf_spots where user_id='00000000-0000-4000-8000-000000000093';
insert into surf_session_conditions(session_id,wave_height,wind_speed,manual_fields) select id,1.75,10,array['wave_height','wind_speed'] from surf_sessions where user_id='00000000-0000-4000-8000-000000000093';
insert into public.surf_sessions(id,user_id,spot_id,started_at,ended_at,notes)
select ('20000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000093',
'2026-11-28T15:01:12.345Z','2026-11-28T17:02:13.456Z','Legacy fixture' from generate_series(101,107) n;

insert into public.surf_spots(id,user_id,name,country,latitude,longitude) values
('10000000-0000-4000-8000-000000000095','00000000-0000-4000-8000-000000000093','만리포',null,36,126);
insert into public.surf_sessions(id,user_id,spot_id,started_at,ended_at) values
('20000000-0000-4000-8000-000000000108','00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000095','2026-11-28T15:00Z','2026-11-28T17:00Z');

create temporary table originals as select 'spot' as kind,to_jsonb(s) as row from surf_spots s where user_id='00000000-0000-4000-8000-000000000093'
union all select 'session',to_jsonb(s) from surf_sessions s where user_id='00000000-0000-4000-8000-000000000093'
union all select 'conditions',to_jsonb(c) from surf_session_conditions c join surf_sessions s on s.id=c.session_id where s.user_id='00000000-0000-4000-8000-000000000093';
`
const ddl=migrationFiles.map(name=>(name.startsWith('20261128000000_')?fixture:'')+fs.readFileSync('supabase/migrations/'+name,'utf8').replace(/^begin;\s*/i,'').replace(/commit;\s*$/i,'')).join('\n')
const checks=`
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select ok(not exists(select 1 from originals o join surf_spots s on s.id=(o.row->>'id')::uuid where o.kind='spot' and to_jsonb(s)-array['country_code','country_name','timezone','search_provider','external_place_id']<>o.row),'Migration preserves every old spot field');
select ok(not exists(select 1 from originals o join surf_sessions s on s.id=(o.row->>'id')::uuid where o.kind='session' and to_jsonb(s)-array['session_timezone','local_date']<>o.row),'Migration preserves every old journal field and exact timestamps');
select ok(not exists(select 1 from originals o join surf_session_conditions c on c.session_id=(o.row->>'session_id')::uuid where o.kind='conditions' and to_jsonb(c)<>o.row),'Manual conditions and source metadata are byte-equivalent JSON');
select is((select count(*) from surf_sessions where user_id='00000000-0000-4000-8000-000000000093' and session_timezone is null and local_date is null),10::bigint,'No automatic timezone/date backfill');
update surf_spots set timezone='Asia/Manila' where id='10000000-0000-4000-8000-000000000094';
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000094'),null::text,'Adding spot timezone does not reinterpret unknown old journal');
select throws_ok($$update surf_sessions set session_timezone='Asia/Manila' where id='20000000-0000-4000-8000-000000000094'$$,'23514',null,'Unknown historical timezone requires review');
select throws_ok($$update surf_sessions set started_at=started_at+interval '1 hour' where id='20000000-0000-4000-8000-000000000094'$$,'23514',null,'Unknown historical instants cannot change silently');
select throws_ok($$update surf_spots set country='KR' where id='10000000-0000-4000-8000-000000000094'$$,'23514',null,'Country edits cannot bypass legacy review');
select throws_ok($$update surf_spots set latitude=0 where id='10000000-0000-4000-8000-000000000093'$$,'23514',null,'Legacy coordinates cannot be moved silently');
update surf_sessions set session_timezone='Asia/Seoul' where id='20000000-0000-4000-8000-000000000093';
select is((select local_date from surf_sessions where id='20000000-0000-4000-8000-000000000093'),'2026-11-29'::date,'Explicit save of Korean history preserves original Seoul date');
select is((select started_at from surf_sessions where id='20000000-0000-4000-8000-000000000093'),'2026-11-28T15:01:12.345Z'::timestamptz,'Korean enrichment never changes exact UTC instant');

select ok(public.wave_log_korean_spot(' kr ',null,null),'Trimmed Korean code is reliable');
select ok(public.wave_log_korean_spot('대한민국','KR','Asia/Seoul'),'Consistent Korean fields are reliable');
select ok(not public.wave_log_korean_spot(null,null,'Asia/Seoul'),'Timezone alone is not Korean legacy evidence');
select ok(not public.wave_log_korean_spot('PH','KR',null),'Conflicting country fields require review');
select ok(not public.wave_log_korean_spot('KR',null,'Asia/Manila'),'Conflicting spot timezone requires review');
select ok(not public.wave_log_korean_spot('Korea',null,null),'Ambiguous country name is not guessed');
select ok(not public.wave_log_korean_spot('',null,null),'Empty country does not become Korea');

insert into surf_spots(id,user_id,name,country,timezone) values
('10000000-0000-4000-8000-000000000101','00000000-0000-4000-8000-000000000093','Replacement Korea',' south korea ',null),
('10000000-0000-4000-8000-000000000102','00000000-0000-4000-8000-000000000093','Unknown location',null,null),
('10000000-0000-4000-8000-000000000103','00000000-0000-4000-8000-000000000093','Bali','ID','Asia/Makassar'),
('10000000-0000-4000-8000-000000000104','00000000-0000-4000-8000-000000000093','Another Bali spot','ID','Asia/Makassar');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000093',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000093","role":"authenticated"}',true);

update surf_sessions set notes='Notes only, old client' where id='20000000-0000-4000-8000-000000000101';
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000101'),'Asia/Seoul','Notes-only old client lazily establishes Korean timezone');
select is((select started_at from surf_sessions where id='20000000-0000-4000-8000-000000000101'),'2026-11-28T15:01:12.345Z'::timestamptz,'Metadata initialization preserves exact UTC start');
select is((select ended_at from surf_sessions where id='20000000-0000-4000-8000-000000000101'),'2026-11-28T17:02:13.456Z'::timestamptz,'Metadata initialization preserves exact UTC end');
select is((select local_date from surf_sessions where id='20000000-0000-4000-8000-000000000101'),'2026-11-29'::date,'Metadata initialization derives Korean local date');

update surf_sessions set started_at='2026-11-28T14:59:12.345Z' where id='20000000-0000-4000-8000-000000000102';
select is((select started_at from surf_sessions where id='20000000-0000-4000-8000-000000000102'),'2026-11-28T14:59:12.345Z'::timestamptz,'Old client start-time edit saves exactly the requested instant');
select is((select local_date from surf_sessions where id='20000000-0000-4000-8000-000000000102'),'2026-11-28'::date,'Overnight edit derives new start date without shifting UTC');
update surf_sessions set ended_at='2026-11-29T00:00:15.678Z' where id='20000000-0000-4000-8000-000000000103';
select is((select ended_at from surf_sessions where id='20000000-0000-4000-8000-000000000103'),'2026-11-29T00:00:15.678Z'::timestamptz,'Old client end-time edit remains available');

update surf_sessions set spot_id='10000000-0000-4000-8000-000000000101' where id='20000000-0000-4000-8000-000000000104';
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000104'),'Asia/Seoul','Old client can replace Korean spot without sending new columns');
select is((select started_at from surf_sessions where id='20000000-0000-4000-8000-000000000104'),'2026-11-28T15:01:12.345Z'::timestamptz,'Spot replacement never adjusts stored UTC');
update surf_sessions set spot_id='10000000-0000-4000-8000-000000000101',session_timezone='Asia/Seoul',ended_at='2026-11-28T18:00:00Z' where id='20000000-0000-4000-8000-000000000105';
select is((select spot_id from surf_sessions where id='20000000-0000-4000-8000-000000000105'),'10000000-0000-4000-8000-000000000101'::uuid,'Current frontend can replace spot and edit time together');
select throws_ok($$update surf_sessions set spot_id='10000000-0000-4000-8000-000000000102' where id='20000000-0000-4000-8000-000000000106'$$,'23514',null,'Legacy replacement cannot use unknown target timezone');
select throws_ok($$update surf_sessions set spot_id='10000000-0000-4000-8000-000000000103' where id='20000000-0000-4000-8000-000000000106'$$,'23514',null,'Legacy Korea cannot silently become Bali');
select throws_ok($$update surf_sessions set session_timezone='Asia/Manila' where id='20000000-0000-4000-8000-000000000106'$$,'23514',null,'Legacy Korean origin rejects a conflicting supplied timezone');
select throws_ok($$update surf_sessions set spot_id='10000000-0000-4000-8000-000000000101',session_timezone='Asia/Seoul' where id='20000000-0000-4000-8000-000000000094'$$,'23514',null,'Unknown history cannot borrow Korean identity from NEW spot');
update surf_sessions set notes='Unknown history notes allowed' where id='20000000-0000-4000-8000-000000000094';
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000094'),null::text,'Notes edit does not date unknown foreign history');
select throws_ok($$update surf_spots set timezone='Asia/Manila' where id='10000000-0000-4000-8000-000000000093'$$,'23514',null,'Spot timezone edits cannot invalidate untagged Korean evidence');

insert into surf_sessions(id,user_id,spot_id,started_at,ended_at) values
('20000000-0000-4000-8000-000000000201','00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000101','2026-11-28T15:00Z','2026-11-28T16:00Z'),
('20000000-0000-4000-8000-000000000202','00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000103','2026-11-28T16:00Z','2026-11-28T17:00Z');
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000201'),'Asia/Seoul','Old client INSERT infers only reliable Korea');
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000202'),'Asia/Makassar','New foreign INSERT can use explicit spot IANA zone');
select is((select local_date from surf_sessions where id='20000000-0000-4000-8000-000000000202'),'2026-11-29'::date,'Foreign local date is not Seoul');
select throws_ok($$insert into surf_sessions(user_id,spot_id,started_at,ended_at) values('00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000102','2026-11-28T15:00Z','2026-11-28T16:00Z')$$,'23514',null,'Unknown new spot still requires explicit timezone');
select throws_ok($$insert into surf_sessions(user_id,spot_id,started_at,ended_at,session_timezone) values('00000000-0000-4000-8000-000000000093','10000000-0000-4000-8000-000000000101','2026-11-28T15:00Z','2026-11-28T16:00Z','Asia/Manila')$$,'23514',null,'Korean INSERT rejects conflicting caller timezone');
update surf_sessions set started_at='2026-11-28T15:30Z',spot_id='10000000-0000-4000-8000-000000000104' where id='20000000-0000-4000-8000-000000000202';
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000202'),'Asia/Makassar','Foreign edits retain immutable IANA snapshot');
select is((select local_date from surf_sessions where id='20000000-0000-4000-8000-000000000202'),'2026-11-28'::date,'Foreign midnight boundary uses Bali, not Seoul date');
select throws_ok($$update surf_sessions set session_timezone=null where id='20000000-0000-4000-8000-000000000202'$$,'23514',null,'Established foreign snapshot cannot be cleared');
select throws_ok($$update surf_sessions set spot_id='10000000-0000-4000-8000-000000000101' where id='20000000-0000-4000-8000-000000000202'$$,'23514',null,'Foreign history cannot silently move to Korea');

update surf_sessions set notes='Name-only history note' where id='20000000-0000-4000-8000-000000000108';
select is((select session_timezone from surf_sessions where id='20000000-0000-4000-8000-000000000108'),null::text,'Korean name and coordinates never replace missing country evidence');
select throws_ok($$update surf_sessions set started_at='2026-11-28T16:00Z' where id='20000000-0000-4000-8000-000000000108'$$,'23514',null,'Missing-country legacy time edits require review');
select throws_ok($$update surf_sessions set spot_id='10000000-0000-4000-8000-000000000101' where id='20000000-0000-4000-8000-000000000108'$$,'23514',null,'Missing-country history cannot borrow the replacement country');
update surf_spots set country_code='KR' where id='10000000-0000-4000-8000-000000000093';
select is((select country_code from surf_spots where id='10000000-0000-4000-8000-000000000093'),'KR','Consistent country-code enrichment remains available');
select throws_ok($$update surf_spots set country='PH' where id='10000000-0000-4000-8000-000000000093'$$,'23514',null,'Country_code cannot hide a conflicting legacy country edit');

reset role;

select * from finish();
`
const result=run('begin;\n'+ddl+'\n'+checks+'\nrollback;')
console.log(result.stdout.split('\n').filter(l=>/^(ok|not ok|#|1\.\.|ROLLBACK)/.test(l)).join('\n'))
if(result.stderr)console.error(result.stderr)
process.exit(result.status || (/^not ok/m.test(result.stdout)?1:0))
