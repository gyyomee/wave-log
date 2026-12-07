-- Disposable fixtures only. No production migration or data mutation.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id) values ('00000000-0000-4000-8000-000000000091'),('00000000-0000-4000-8000-000000000092');
insert into public.surf_spots(id,user_id,name,country_code,country_name,timezone,search_provider,external_place_id,latitude,longitude) values
('10000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000091','Bali test','ID','Indonesia','Asia/Makassar','geoapify','fixture-a',-8.6,115.1),
('10000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000092','Manila test','PH','Philippines','Asia/Manila','manual',null,15.7,121.5);
insert into public.surf_sessions(id,user_id,spot_id,started_at,ended_at,session_timezone) values
('20000000-0000-4000-8000-000000000092','00000000-0000-4000-8000-000000000092','10000000-0000-4000-8000-000000000092','2026-11-28T16:00Z','2026-11-28T17:00Z','Asia/Manila');
set local role authenticated;
select set_config('request.jwt.claim.sub','00000000-0000-4000-8000-000000000091',true);
select set_config('request.jwt.claims','{"sub":"00000000-0000-4000-8000-000000000091","role":"authenticated"}',true);
select is((select count(*) from surf_spots),1::bigint,'International metadata remains owner-private');
select is((select count(*) from surf_sessions),0::bigint,'Other user international journal is invisible');
select throws_ok($$insert into surf_spots(user_id,name,timezone) values('00000000-0000-4000-8000-000000000091','Invalid','+08:00')$$,'23514',null,'Reject permanent UTC offsets');
select throws_ok($$insert into surf_spots(user_id,name,country_code) values('00000000-0000-4000-8000-000000000091','Invalid','id')$$,'23514',null,'Country codes are normalized uppercase');
select is((select column_default::text from information_schema.columns where table_schema='public' and table_name='surf_sessions' and column_name='session_timezone'),null::text,'No blanket timezone default; INSERT resolves each owned spot');
select throws_ok($$insert into surf_sessions(user_id,spot_id,started_at,ended_at,session_timezone) values('00000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000091','2026-11-28T16:00Z','2026-11-28T17:00Z','Asia/Seoul')$$,'23514',null,'Reject spot/session timezone mismatch');
select throws_ok($$insert into surf_sessions(user_id,spot_id,started_at,ended_at,session_timezone) values('00000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000092','2026-11-28T16:00Z','2026-11-28T17:00Z','Asia/Manila')$$,'23503',null,'Composite ownership FK rejects another user spot');
insert into surf_sessions(id,user_id,spot_id,started_at,ended_at,session_timezone,local_date) values
('20000000-0000-4000-8000-000000000091','00000000-0000-4000-8000-000000000091','10000000-0000-4000-8000-000000000091','2026-11-28T16:00:12.345Z','2026-11-28T17:00Z','Asia/Makassar','2000-01-01');
select is((select local_date from surf_sessions),'2026-11-29'::date,'Server derives local date rather than trusting caller');
select is((select country_name from surf_spots),'Indonesia','Country metadata saved');
select is((select external_place_id from surf_spots),'fixture-a','External place provenance saved');
update surf_sessions set notes='Updated own journal';
select is((select notes from surf_sessions),'Updated own journal','Own journal update succeeds');
select throws_ok($$update surf_sessions set session_timezone='Asia/Seoul'$$,'23514',null,'Saved timezone cannot be reinterpreted');
select throws_ok($$update surf_sessions set user_id='00000000-0000-4000-8000-000000000092'$$,'42501',null,'Ownership changes are rejected');
select throws_ok($$update surf_spots set user_id='00000000-0000-4000-8000-000000000092'$$,'42501',null,'Spot ownership changes are rejected');
with changed as(update surf_spots set timezone='Asia/Tokyo' where id='10000000-0000-4000-8000-000000000092' returning id)
select is((select count(*) from changed),0::bigint,'Cannot update another user timezone');
with changed as(delete from surf_sessions where id='20000000-0000-4000-8000-000000000092' returning id)
select is((select count(*) from changed),0::bigint,'Cannot delete another user journal');
update surf_spots set timezone='Asia/Jayapura';
select is((select session_timezone from surf_sessions),'Asia/Makassar','Spot metadata changes never reinterpret existing snapshot');
delete from surf_sessions;
select is((select count(*) from surf_sessions),0::bigint,'Own journal deletion succeeds');
delete from surf_spots;
select is((select count(*) from surf_spots),0::bigint,'Own spot deletion succeeds');
reset role;
set local role anon;
select throws_ok($$select timezone from public.surf_spots$$,'42501',null,'Anonymous cannot read private location metadata');
select throws_ok($$select session_timezone from public.surf_sessions$$,'42501',null,'Anonymous cannot read journal timezone');
reset role;
select * from finish();
rollback;
