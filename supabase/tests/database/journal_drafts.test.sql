begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id) values ('87400000-0000-4000-8000-000000000001'),('87400000-0000-4000-8000-000000000002');
insert into surf_spots(id,user_id,name,timezone) values
('87400000-0000-4000-8001-000000000001','87400000-0000-4000-8000-000000000001','Draft beach','Asia/Seoul');
create function pg_temp.finalize(id uuid, rev integer,req uuid)
returns jsonb language sql as $$
  select public.finalize_journal_draft(id,rev,req,id,true,
    '{"spot_id":"87400000-0000-4000-8001-000000000001","started_at":"2026-12-13T00:00:00Z","ended_at":"2026-12-13T01:00:00Z","session_timezone":"Asia/Seoul","board_name":null,"overall_rating":3,"wave_rating":3,"crowd_level":3,"notes":"Draft finalized"}',
    null,null,null,null);
$$;
set local role anon;
select throws_ok($$select public.list_journal_drafts()$$,'42501',null,'No anonymous draft listing');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','87400000-0000-4000-8000-000000000001',true);
select set_config('wave_log.test_draft',public.save_journal_draft(null,null,'{"form":{"notes":"initial"}}')->>'id',true);
select is((select expires_at-updated_at from journal_drafts),interval '168 hours','Retention is exactly 168 hours');
select set_config('wave_log.test_expiry',(select expires_at::text from journal_drafts),true);
select is(jsonb_array_length(public.list_journal_drafts()->'drafts'),1,'List active draft');
select is(public.open_journal_draft(current_setting('wave_log.test_draft')::uuid)->'payload'->'form'->>'notes','initial','Open restores original draft');
select is((select expires_at::text from journal_drafts),current_setting('wave_log.test_expiry'),'View and reopen do not renew');
select is(public.save_journal_draft(current_setting('wave_log.test_draft')::uuid,1,'{"form":{"notes":"initial"}}')->>'revision','1','Unchanged save is a no-op');
select is((select expires_at::text from journal_drafts),current_setting('wave_log.test_expiry'),'Unchanged save does not renew expiry');
select is(public.save_journal_draft(current_setting('wave_log.test_draft')::uuid,1,'{"form":{"notes":"changed"}}')->>'revision','2','Meaningful update advances version');
select ok((select expires_at>current_setting('wave_log.test_expiry')::timestamptz and expires_at-updated_at=interval '168 hours' from journal_drafts),'Meaningful update renews expiry');
select set_config('wave_log.test_expiry',(select expires_at::text from journal_drafts),true);
select throws_ok($$select public.save_journal_draft(current_setting('wave_log.test_draft')::uuid,1,'{"form":{"notes":"stale"}}')$$,'PWL05',null,'Stale save cannot update');
select throws_ok($$select public.save_journal_draft(current_setting('wave_log.test_draft')::uuid,2,'{}')$$,'23514',null,'Failed update rejects invalid payload');
select is((select expires_at::text from journal_drafts),current_setting('wave_log.test_expiry'),'Failed/stale writes cannot renew expiry');
select throws_ok($$update journal_drafts set payload='{"form":{}}'$$,'PWL05',null,'Direct payload change requires a revision');
select throws_ok($$update journal_drafts set payload='{"form":{}}',expected_revision=1$$,'PWL05',null,'Direct stale revision rejected');
select ok((select revision=2 and expected_revision is null and payload->'form'->>'notes'='changed' from journal_drafts),'RPC consumed revision and stale writes did not mutate data');
select throws_ok($$update journal_drafts set expires_at=now()+interval '30 days'$$,'42501',null,'Client cannot choose timestamps');
select throws_ok($$select public.cleanup_expired_journal_drafts()$$,'42501',null,'Client cannot invoke cleanup');
select set_config('request.jwt.claim.sub','87400000-0000-4000-8000-000000000002',true);
select is(jsonb_array_length(public.list_journal_drafts()->'drafts'),0,'Foreign drafts are invisible');
select is(public.open_journal_draft(current_setting('wave_log.test_draft')::uuid),null::jsonb,'Cannot open another user draft');
select throws_ok($$select pg_temp.finalize(current_setting('wave_log.test_draft')::uuid,2,'87400000-0000-4000-8002-000000000001')$$,'PWL04',null,'Foreign draft finalization denied');
reset role;
update journal_drafts set expires_at=clock_timestamp()-interval '1 second' where id=current_setting('wave_log.test_draft')::uuid;
set local role authenticated;
select set_config('request.jwt.claim.sub','87400000-0000-4000-8000-000000000001',true);
select is(jsonb_array_length(public.list_journal_drafts()->'drafts'),0,'Expired draft hidden before physical cleanup');
select is(public.open_journal_draft(current_setting('wave_log.test_draft')::uuid),null::jsonb,'Expired draft cannot reopen');
select throws_ok($$select public.save_journal_draft(current_setting('wave_log.test_draft')::uuid,2,'{"form":{}}')$$,'PWL04',null,'Offline update cannot resurrect expired draft');
select throws_ok($$select pg_temp.finalize(current_setting('wave_log.test_draft')::uuid,2,'87400000-0000-4000-8002-000000000001')$$,'PWL04',null,'Expired draft cannot finalize');
select set_config('wave_log.test_live',public.save_journal_draft(null,null,'{"form":{}}')->>'id',true);
select set_config('wave_log.test_live2',public.save_journal_draft(null,null,'{"form":{}}')->>'id',true);
select is(pg_temp.finalize(current_setting('wave_log.test_live')::uuid,1,'87400000-0000-4000-8002-000000000002')->>'replayed','false','Live draft saves through atomic journal path');
select is(public.open_journal_draft(current_setting('wave_log.test_live')::uuid),null::jsonb,'Finalized draft payload removed');
reset role;
select public.cleanup_expired_journal_drafts();
select is((select count(*) from journal_drafts where id=current_setting('wave_log.test_draft')::uuid),0::bigint,'Expired payload physically removed');
select is((select count(*) from journal_drafts where id=current_setting('wave_log.test_live2')::uuid),1::bigint,'Active draft not removed');
select is((select count(*) from surf_sessions where id=current_setting('wave_log.test_live')::uuid),1::bigint,'Final journal unaffected by cleanup');
select is((select count(*) from journal_mutation_receipts where request_id='87400000-0000-4000-8002-000000000002'),1::bigint,'Uncertain final save receipt preserved');
select lives_ok($$select public.assert_account_deletion_dependencies()$$,'Account deletion dependency audit accepts reviewed draft table');
set local role authenticated;
select is(pg_temp.finalize(current_setting('wave_log.test_live')::uuid,1,'87400000-0000-4000-8002-000000000002')->>'replayed','true','Finalization response loss can reconcile after payload removal');
select throws_ok($$select public.save_journal_draft(current_setting('wave_log.test_live')::uuid,1,'{"form":{}}')$$,'PWL04',null,'Delayed write cannot recreate finalized draft');
with removed as (delete from journal_drafts where id=current_setting('wave_log.test_live')::uuid returning id)
select is((select count(*) from removed),0::bigint,'Deleting by finalized journal ID affects no draft');
with removed as (delete from journal_drafts where id=current_setting('wave_log.test_live2')::uuid returning id)
select is((select id::text from removed),current_setting('wave_log.test_live2'),'Manual delete confirms the selected draft ID');
select is((select notes from surf_sessions where id=current_setting('wave_log.test_live')::uuid),'Draft finalized','Manual draft deletion preserves the finalized journal');
select throws_ok($$select public.save_journal_draft(current_setting('wave_log.test_live2')::uuid,1,'{"form":{}}')$$,'PWL04',null,'Delayed write cannot recreate deleted draft');
reset role;
select * from finish();
rollback;
