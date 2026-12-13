// This probe uses the local Docker database only and removes its own fixtures.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'

const args=['exec','-i','supabase_db_wave-log','psql','-X','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1']
function sql(query){
  const run=spawnSync('docker',args,{input:query,encoding:'utf8',timeout:10000})
  if(run.status!==0)throw new Error(run.stderr||run.error?.message||'Local PostgreSQL failed')
  return run.stdout.trim()
}
function worker(query){
  const child=spawn('docker',args)
  const log={out:'',err:''}
  const exited=new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve)})
  child.stdout.on('data',chunk=>{log.out+=chunk})
  child.stderr.on('data',chunk=>{log.err+=chunk})
  child.stdin.on('error',()=>{})
  child.stdin.write("set statement_timeout='12s';\n"+query+'\n')
  return {child,log,exited}
}
async function until(check,limit=50){
  for(let i=0;i<limit;i++){if(check())return;await sleep(150)}
  throw new Error('Local concurrency or Cron probe timed out')
}

const owner=randomUUID(),expiring=randomUUID(),active=randomUUID(),job='wave-log-draft-qa-'+owner,writerName='draft-'+owner
let holder,writer,jobId,userCreated
try{
  assert.equal(sql("select count(*) from cron.job where jobname='wave-log-expired-journal-drafts' and active and schedule='0 * * * *';"),'1')
  assert.equal(sql('select count(*) from public.journal_drafts where expires_at<=clock_timestamp();'),'0','Refusing to clean up unrelated expired drafts')
  sql("insert into auth.users(id) values ('"+owner+"');");userCreated=true
  sql("insert into public.journal_drafts(id,user_id,payload) values ('"+expiring+"','"+owner+"','{\"form\":{}}'),('"+active+"','"+owner+"','{\"form\":{}}');")
  holder=worker("begin; select 'held' from public.journal_drafts where id='"+expiring+"' for update;")
  await until(()=>holder.log.out.split('\n').includes('held'))
  writer=worker("\\set VERBOSITY verbose\nset application_name='"+writerName+"'; begin; set local role authenticated; "+
    "select set_config('request.jwt.claim.sub','"+owner+"',true);"+
    "select public.save_journal_draft('"+expiring+"',1,'{\"form\":{\"notes\":\"delayed update\"}}');")
  await until(()=>sql("select wait_event_type from pg_stat_activity where application_name='"+writerName+"';")==='Lock')
  writer.child.stdin.end('commit;\n')
  jobId=sql("select cron.schedule('"+job+"','2 seconds','select public.cleanup_expired_journal_drafts();');")
  assert.match(jobId,/^\d+$/)
  holder.child.stdin.end("update public.journal_drafts set expires_at=clock_timestamp()-interval '1 second' where id='"+expiring+"'; commit;\n")
  assert.equal(await holder.exited,0,holder.log.err)
  assert.notEqual(await writer.exited,0,writer.log.out)
  assert.match(writer.log.err,/\bPWL04\b/)
  await until(()=>sql("select count(*) from cron.job_run_details where jobid="+jobId+" and status='succeeded';")!=='0',100)
  assert.equal(sql("select string_agg(id::text,',') from public.journal_drafts where user_id='"+owner+"';"),active)
  console.log('Local draft: a blocked autosave could not revive expired data; pg_cron removed only the expired fixture.')
}finally{
  for(const process of [holder,writer])if(process&&!process.child.stdin.destroyed)process.child.stdin.end('rollback;\n')
  if(jobId&&/^\d+$/.test(jobId))sql('select cron.unschedule('+jobId+');')
  if(userCreated)sql("delete from auth.users where id='"+owner+"';")
}
