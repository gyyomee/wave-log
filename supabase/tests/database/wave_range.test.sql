-- Disposable/local database only. All fixtures roll back.
begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id) values ('12000000-0000-4000-8000-000000000001'),('12000000-0000-4000-8000-000000000002');
insert into public.user_preferences(user_id,wind_speed_unit,preferred_wave_max_m)
values ('12000000-0000-4000-8000-000000000002','m/s',4);
set local role authenticated;
select set_config('request.jwt.claim.sub','12000000-0000-4000-8000-000000000001',true);
select lives_ok($$insert into public.user_preferences(user_id,preferred_wave_min_m) values(auth.uid(),0)$$,'First range write may omit wind and maximum');
select is((select wind_speed_unit from public.user_preferences),'kts','Existing wind default survives');
select lives_ok($$update public.user_preferences set wind_speed_unit='m/s'$$,'Wind can change independently');
select lives_ok($$insert into public.user_preferences(user_id,preferred_wave_min_m,preferred_wave_max_m) values(auth.uid(),null,2)
 on conflict(user_id) do update set preferred_wave_min_m=excluded.preferred_wave_min_m,preferred_wave_max_m=excluded.preferred_wave_max_m$$,'Partial preference upsert');
select is((select wind_speed_unit from public.user_preferences),'m/s','Range upsert leaves wind setting untouched');
select throws_ok($$update public.user_preferences set preferred_wave_min_m=3$$,'23514',null,'Reject inverted range');
select throws_ok($$update public.user_preferences set preferred_wave_min_m=-1$$,'23514',null,'Reject negative bound');
select throws_ok($$update public.user_preferences set preferred_wave_max_m='Infinity'$$,'23514',null,'Reject infinite bound');
select throws_ok($$update public.user_preferences set preferred_wave_max_m='NaN'$$,'23514',null,'Reject NaN bound');
select lives_ok($$update public.user_preferences set preferred_wave_min_m=null, preferred_wave_max_m=null$$,'Clear range without deleting preferences');
select is((select count(*) from public.user_preferences where preferred_wave_max_m=4),0::bigint,'Cannot read another owner range');
with changed as (update public.user_preferences set preferred_wave_max_m=8 where user_id='12000000-0000-4000-8000-000000000002' returning 1)
select is(count(*),0::bigint,'Cannot edit another owner range') from changed;
reset role;
set local role anon;
select throws_ok($$select preferred_wave_min_m from public.user_preferences$$,'42501',null,'Anonymous read rejected');
reset role;
select lives_ok($$select public.assert_account_deletion_dependencies()$$,'Same preference table and foreign key pass deletion audit');
select * from finish();
rollback;
