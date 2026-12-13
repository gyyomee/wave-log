// Uses a disposable database in the local Supabase PostgreSQL container, not the app database.
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'

const database='wave_log_journal_test_'+randomBytes(5).toString('hex')
const args=db=>['exec','-i','supabase_db_wave-log','psql','-X','-U','postgres','-d',db,'-At','-v','ON_ERROR_STOP=1']
function sql(db,query){
  const run=spawnSync('docker',args(db),{input:query,encoding:'utf8',timeout:10000})
  if(run.status!==0)throw new Error(run.stderr||run.error?.message||'Local PostgreSQL failed')
  return run.stdout.trim()
}
const migrations=['20261101000000_surf_journal','20261101010000_marine_samples','20261101020000_session_conditions',
  '20261101030000_condition_intervals_tides','20261122010000_user_equipment','20261128000000_international_spots',
  '20261203000000_timezone_condition_validation','20261213000000_atomic_journal_save']
const owner='dc000000-0000-4000-8000-000000000001',spot='dc000000-0000-4000-8000-000000000002',id='dc000000-0000-4000-8000-000000000003'
const call="select save_surf_journal('"+id+"','"+id+"',true,'"+
  JSON.stringify({spot_id:spot,started_at:'2026-12-13T00:00:00Z',ended_at:'2026-12-13T01:00:00Z',session_timezone:'Asia/Seoul',
    board_name:null,overall_rating:3,wave_rating:3,crowd_level:3,notes:null})+
  "','{}',null,null,null)->>'replayed';"
function worker(label){
  const child=spawn('docker',args(database))
  const log={out:'',err:''}
  const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)})
  child.stdout.on('data',chunk=>{log.out+=chunk})
  child.stderr.on('data',chunk=>{log.err+=chunk})
  child.stdin.on('error',()=>{})
  child.stdin.write("set application_name='"+label+"'; set statement_timeout='7s'; begin; set local role authenticated; "+
    "select set_config('request.jwt.claim.sub','"+owner+"',true);\n"+call+"\n")
  return {child,log,exited}
}
const until=async fn=>{
  for(let i=0;i<50;i++){if(fn())return;await sleep(50)}
  throw new Error('Local concurrency probe timed out')
}
let created=false,first,second
try{
  sql('postgres','create database '+database+';');created=true
  sql(database,"create schema auth; create table auth.users (id uuid primary key); "+
    "create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$; "+
    "grant usage on schema auth to authenticated;")
  for(const migration of migrations)sql(database,readFileSync('supabase/migrations/'+migration+'.sql','utf8'))
  sql(database,"insert into auth.users values ('"+owner+"'); insert into surf_spots(id,user_id,name,timezone) values ('"+spot+"','"+owner+"','Beach','Asia/Seoul');")
  first=worker('wave_log_first')
  await until(()=>first.log.out.split('\n').includes('false'))
  second=worker('wave_log_second')
  await until(()=>sql(database,"select wait_event_type from pg_stat_activity where application_name='wave_log_second';")==='Lock')
  first.child.stdin.end('commit;\n')
  second.child.stdin.end('commit;\n')
  assert.equal(await first.exited,0,first.log.err)
  assert.equal(await second.exited,0,second.log.err)
  assert.ok(second.log.out.split('\n').includes('true'),second.log.out)
  assert.match(sql(database,'select (select count(*) from surf_sessions),(select count(*) from surf_session_conditions),(select count(*) from journal_mutation_receipts);'),/^1\|1\|1$/)
  console.log('Concurrent local requests: one session, one condition, one receipt; second request replayed.')
}finally{
  for(const process of [first,second])if(process&&!process.child.stdin.destroyed)process.child.stdin.end('rollback;\n')
  if(created)sql('postgres','drop database '+database+' with (force);')
}
