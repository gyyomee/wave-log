begin;
create extension if not exists pgtap with schema extensions;
set local search_path=public,extensions;
select no_plan();
insert into auth.users(id) values ('91600000-0000-4000-8000-000000000001'),('91600000-0000-4000-8000-000000000002');
insert into surf_spots(id,user_id,name,timezone) values
 ('91600000-0000-4000-8001-000000000001','91600000-0000-4000-8000-000000000001','Versioned beach','Asia/Seoul');
create function pg_temp.body(note text) returns jsonb language sql as $$
  select '{"spot_id":"91600000-0000-4000-8001-000000000001","started_at":"2026-12-13T00:00:00Z",
   "ended_at":"2026-12-13T01:00:00Z","session_timezone":"Asia/Seoul","board_name":null,"overall_rating":3,
   "wave_rating":3,"crowd_level":3}'::jsonb||jsonb_build_object('notes',note);
$$;
create function pg_temp.edit(id uuid,req int,rev int,note text,height numeric) returns jsonb language sql as $$
  select public.save_surf_journal_v2(('91600000-0000-4000-8010-'||lpad(req::text,12,'0'))::uuid,id,false,
    pg_temp.body(note),jsonb_build_object('wave_height',height),null,null,null,rev);
$$;
create function pg_temp.cloud(seq int, note text) returns jsonb language sql as $$
  select public.create_journal_draft(('91600000-0000-4000-8011-'||lpad(seq::text,12,'0'))::uuid,
    jsonb_build_object('form',jsonb_build_object('notes',note)));
$$;
create function pg_temp.finalize_draft(id uuid,rev int) returns jsonb language sql as $$
  select public.finalize_journal_draft(id,rev,'91600000-0000-4000-8012-000000000001',id,true,pg_temp.body('finalized'),
    '{"wave_height":1.3}',null,null,null);
$$;

set local role anon;
select throws_ok($$select pg_temp.cloud(1,'draft')$$,'42501',null,'Anonymous cannot create a draft');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','91600000-0000-4000-8000-000000000001',true);
select set_config('qa.journal','91600000-0000-4000-8002-000000000001',true);
select ok(not has_table_privilege('surf_sessions','UPDATE') and not has_table_privilege('surf_sessions','DELETE'),'Direct journal update and delete forbidden');
select ok(not has_table_privilege('surf_session_conditions','INSERT,UPDATE,DELETE')
  and not has_table_privilege('surf_session_marine_samples','INSERT,UPDATE,DELETE'),'Direct environment mutations forbidden');
select ok(not has_column_privilege('journal_drafts','payload','INSERT,UPDATE') and not has_table_privilege('journal_drafts','DELETE'),'Direct draft mutations forbidden');
select ok(not has_table_privilege('journal_mutation_receipts','INSERT')
  and not has_function_privilege('public.wave_log_apply_journal(uuid,uuid,boolean,jsonb,jsonb,jsonb,text,text)','EXECUTE'),'Receipt and private writer cannot be used directly');
select ok(not has_function_privilege('public.replace_session_marine(uuid,jsonb)','EXECUTE'),'Legacy marine RPC cannot write');
select is(public.save_surf_journal('91600000-0000-4000-8003-000000000001',current_setting('qa.journal')::uuid,true,
    pg_temp.body('initial'),'{"wave_height":0.8}',null,null,null)#>>'{session,revision}','1','Legacy atomic create remains supported');
select throws_ok($$select pg_temp.edit(current_setting('qa.journal')::uuid,1,null,'old edit',1.1)$$,'PWL07',null,'Unversioned edit fails closed');
select is(pg_temp.edit(current_setting('qa.journal')::uuid,1,1,'first edit',1.1)#>>'{session,revision}','2','Versioned edit advances revision');
select throws_ok($$select pg_temp.edit(current_setting('qa.journal')::uuid,2,1,'stale edit',2.2)$$,'PWL06',null,'Stale journal and condition edit rejected');
select is((select wave_height from surf_session_conditions where session_id=current_setting('qa.journal')::uuid),1.1::numeric,'Stale edit did not mutate environment');
select throws_ok($$select public.delete_surf_journal(current_setting('qa.journal')::uuid,1)$$,'PWL06',null,'Stale journal delete rejected');
select is(pg_temp.edit(current_setting('qa.journal')::uuid,3,2,'third edit',1.5)#>>'{session,revision}','3','Later edit advances revision');
select is(pg_temp.edit(current_setting('qa.journal')::uuid,1,1,'first edit',1.1)->>'replayed','true','Earlier edit replay confirmed after later edit');
select throws_ok($$select pg_temp.edit(current_setting('qa.journal')::uuid,1,3,'first edit',1.1)$$,'PWL01',null,'Expected revision is part of fingerprint');
select is(public.save_surf_journal('91600000-0000-4000-8003-000000000001',current_setting('qa.journal')::uuid,true,
    pg_temp.body('initial'),'{"wave_height":0.8}',null,null,null)->>'replayed','true','Pre-cutover receipt format remains replayable');
select is(public.delete_surf_journal(current_setting('qa.journal')::uuid,3)->>'outcome','deleted','Versioned journal delete succeeds');
select is(pg_temp.edit(current_setting('qa.journal')::uuid,1,1,'first edit',1.1)->>'deleted','true','Receipt reconciles without resurrecting a deleted journal');
select is((select count(*) from surf_session_conditions),0::bigint,'Conditions cascade on parent delete');

select throws_ok($$select public.save_journal_draft(null,null,'{"form":{}}')$$,'PWL07',null,'Legacy draft creation fails closed');
select set_config('qa.draft',pg_temp.cloud(1,'draft')->>'id',true);
select set_config('qa.expiry',(select expires_at::text from journal_drafts where id=current_setting('qa.draft')::uuid),true);
select is(pg_temp.cloud(1,'draft')->>'id',current_setting('qa.draft'),'Same creation ID returns same draft');
select isnt(pg_temp.cloud(2,'draft')->>'id',current_setting('qa.draft'),'Independent creation has a different draft');
select throws_ok($$select pg_temp.cloud(1,'different')$$,'PWL01',null,'Creation key cannot change its payload');
select is((select expires_at::text from journal_drafts where id=current_setting('qa.draft')::uuid),current_setting('qa.expiry'),'Replay does not renew expiry');
select is((select expires_at-updated_at from journal_drafts where id=current_setting('qa.draft')::uuid),interval '168 hours','Seven-day retention unchanged');
select is(public.save_journal_draft(current_setting('qa.draft')::uuid,1,'{"form":{"notes":"updated"}}')->>'revision','2','Draft update advances revision');
select throws_ok($$select public.delete_journal_draft(current_setting('qa.draft')::uuid,1)$$,'PWL05',null,'Stale deletion preserves the updated draft');
select throws_ok($$select pg_temp.finalize_draft(current_setting('qa.draft')::uuid,1)$$,'PWL05',null,'Stale finalization blocked');
select is(pg_temp.finalize_draft(current_setting('qa.draft')::uuid,2)#>>'{session,notes}','finalized','Atomic finalization accepts current revision');
select is(pg_temp.finalize_draft(current_setting('qa.draft')::uuid,2)->>'replayed','true','Finalization replays after draft removal');
select is(pg_temp.cloud(1,'draft')->>'closed','true','Creation replay after finalization cannot recreate draft');
select set_config('qa.deleted',pg_temp.cloud(2,'draft')->>'id',true);
select is(public.delete_journal_draft(current_setting('qa.deleted')::uuid,1)->>'id',current_setting('qa.deleted'),'Current draft deletion succeeds');
select is(pg_temp.cloud(2,'draft')->>'closed','true','Creation replay after deletion cannot recreate draft');
select set_config('qa.expiring',pg_temp.cloud(3,'expiry')->>'id',true);
reset role;
update journal_drafts set expires_at=clock_timestamp()-interval '1 second' where id=current_setting('qa.expiring')::uuid;
set local role authenticated;
select is(pg_temp.cloud(3,'expiry')->>'closed','true','Expired draft is not reopened before cleanup');
reset role;
select public.cleanup_expired_journal_drafts();
set local role authenticated;
select is(pg_temp.cloud(3,'expiry')->>'closed','true','Expired draft is not recreated after cleanup');
select set_config('request.jwt.claim.sub','91600000-0000-4000-8000-000000000002',true);
select is((select count(*) from surf_sessions),0::bigint,'Other account cannot read finalized journal');
select is(public.delete_surf_journal(current_setting('qa.draft')::uuid,1)->>'outcome','absent','Other account cannot delete journal');
select throws_ok($$select public.delete_journal_draft(current_setting('qa.draft')::uuid,1)$$,'PWL04',null,'Missing/foreign draft cannot be deleted');
select isnt(pg_temp.cloud(1,'draft')->>'id',current_setting('qa.draft'),'Creation key belongs to authenticated account');
reset role;
select lives_ok($$select public.assert_account_deletion_dependencies()$$,'Dependency audit recognizes receipt FK');
delete from auth.users where id in ('91600000-0000-4000-8000-000000000001','91600000-0000-4000-8000-000000000002');
select is((select count(*) from journal_draft_create_receipts where user_id::text like '91600000-%'),0::bigint,'Owner deletion cascades creation receipts');
select * from finish();
rollback;
