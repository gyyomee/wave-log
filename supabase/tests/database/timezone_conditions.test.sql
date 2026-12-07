begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
select ok(public.wave_log_valid_tides('[]'::jsonb),'Empty tides remain optional');
select ok(public.wave_log_valid_tides('[{"id":"legacy","type":"high","source":"manual","timezone":"Asia/Seoul","date":"2026-12-03","time":"00:30","occurred_at":"2026-12-02T15:30:00Z","height_cm":null}]'::jsonb),'Historical Seoul tides remain valid without changing UTC');
select ok(public.wave_log_valid_tides('[{"id":"ph","type":"low","source":"manual","timezone":"Asia/Manila","date":"2026-12-03","time":"00:15","occurred_at":"2026-12-02T16:15:00Z","height_cm":0}]'::jsonb),'Overnight Philippines tide accepts exact UTC and zero height');
select ok(public.wave_log_valid_tides('[{"id":"a","type":"high","source":"manual","timezone":"America/New_York","date":"2026-11-01","time":"01:30","occurred_at":"2026-11-01T05:30:00Z"},{"id":"b","type":"low","source":"manual","timezone":"America/New_York","date":"2026-11-01","time":"01:30","occurred_at":"2026-11-01T06:30:00Z"}]'::jsonb),'Both explicit DST fold instants survive independently');
select ok(not public.wave_log_valid_tides('[{"id":"gap","type":"high","source":"manual","timezone":"America/New_York","date":"2026-03-08","time":"02:30","occurred_at":"2026-03-08T07:30:00Z"}]'::jsonb),'DST gap is rejected');
select ok(not public.wave_log_valid_tides('[{"id":"bad","type":"low","source":"manual","timezone":"Asia/Manila","date":"2026-12-03","time":"00:15","occurred_at":"2026-12-02T15:15:00Z"}]'::jsonb),'Wrong UTC offset is rejected');
select ok(not public.wave_log_valid_tides('[{"id":"bad","type":"low","source":"manual","timezone":"+08:00","date":"2026-12-03","time":"00:15","occurred_at":"2026-12-02T16:15:00Z"}]'::jsonb),'Permanent offsets cannot replace IANA zones');
select ok(not public.wave_log_valid_tides('[{"id":"bad","type":"low","source":"khoa","timezone":"Asia/Seoul","date":"2026-12-03","time":"00:15","occurred_at":"2026-12-02T15:15:00Z"}]'::jsonb),'KHOA still requires station and original provenance');
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000031'),('10000000-0000-4000-8000-000000000032');
insert into surf_spots(id,user_id,name,country_code,timezone) values
('11000000-0000-4000-8000-000000000031','10000000-0000-4000-8000-000000000031','Local fixture','IN','Asia/Kolkata');
insert into surf_sessions(id,user_id,spot_id,started_at,ended_at,session_timezone) values
('12000000-0000-4000-8000-000000000031','10000000-0000-4000-8000-000000000031','11000000-0000-4000-8000-000000000031','2026-12-03T03:30:00Z','2026-12-03T04:30:00Z','Asia/Kolkata');
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000031',true);
select lives_ok($$insert into surf_session_conditions(session_id,tide_events) values
('12000000-0000-4000-8000-000000000031','[{"id":"in","type":"high","source":"manual","timezone":"Asia/Kolkata","date":"2026-12-03","time":"09:00","occurred_at":"2026-12-03T03:30:00Z"}]')$$,'Own overseas tide saves through existing RLS');
select lives_ok($$insert into surf_session_marine_samples(session_id,sampled_at,data_provider,data_model,data_source_type,requested_latitude,requested_longitude,spot_id,session_started_at,session_ended_at)
values ('12000000-0000-4000-8000-000000000031','2026-12-03T03:30:00Z','open-meteo','fixture','forecast',10,75,'11000000-0000-4000-8000-000000000031','2026-12-03T03:30:00Z','2026-12-03T04:30:00Z')$$,'Local hourly sample at UTC :30 is accepted');
select throws_ok($$update surf_session_marine_samples set sampled_at='2026-12-03T03:30:01Z'$$,'23514',null,'Sub-minute samples are rejected');
select is((select started_at from surf_sessions),'2026-12-03T03:30:00Z'::timestamptz,'Session timestamp is not rewritten');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000032',true);
select is((select count(*) from surf_session_conditions),0::bigint,'Other user cannot read foreign tides');
select is((select count(*) from surf_session_marine_samples),0::bigint,'Other user cannot read fractional-zone samples');
with changed as(update surf_session_conditions set tide_events='[]' returning session_id)
select is((select count(*) from changed),0::bigint,'Other user cannot modify tides');
reset role;
set local role anon;
select throws_ok($$select public.wave_log_valid_tides('[]')$$,'42501',null,'Anonymous cannot call validation RPC');
reset role;
select ok(not public.wave_log_valid_tides('[{"id":"seconds","type":"high","source":"manual","timezone":"Asia/Seoul","date":"2026-12-03","time":"09:00","occurred_at":"2026-12-03T00:00:01Z"}]'::jsonb),'Tide events still require exact minute precision');
select * from finish();
rollback;
