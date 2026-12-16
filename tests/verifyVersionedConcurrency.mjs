// Ordinary authenticated writes against isolated fixtures on local Supabase.
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {spawn,spawnSync} from 'node:child_process'
import {setTimeout as sleep} from 'node:timers/promises'

const args=['exec','-i','supabase_db_wave-log','psql','-X','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1']
const owner=randomUUID(),creation=randomUUID(),spot=randomUUID(),session=randomUUID()
const active=new Set()
function sql(input){
  const result=spawnSync('docker',args,{input,encoding:'utf8',timeout:12000})
  if(result.status)throw new Error(result.stderr||result.error?.message)
  return result.stdout.trim()
}
function transaction(query){
  const label='wave-log-qa-'+randomUUID()
  const child=spawn('docker',args)
  active.add(child)
  const log={out:'',err:''}
  child.stdout.on('data',s=>{log.out+=s})
  child.stderr.on('data',s=>{log.err+=s})
  child.stdin.on('error',()=>{})
  const done=new Promise((resolve,reject)=>{
    child.once('error',reject)
    child.once('exit',code=>{active.delete(child);resolve(code)})
  })
  child.stdin.write("\\set VERBOSITY verbose\nset statement_timeout='10s'; set application_name='"+label+"'; begin; set local role authenticated; "+
    "select set_config('request.jwt.claim.sub','"+owner+"',true); "+query+";\n")
  return {child,log,done,label}
}
async function until(test){
  for(let i=0;i<40;i++){if(test())return;await sleep(100)}
  throw Error('Local concurrency assertion timed out')
}
async function compete(first,second,{code,success}={}){
  const a=transaction(first)
  await until(()=>a.log.out.split('\n').includes('ready'))
  const b=transaction(second)
  await until(()=>sql("select wait_event_type from pg_stat_activity where application_name='"+b.label+"'")==='Lock')
  a.child.stdin.end('commit;\n')
  b.child.stdin.end('commit;\n')
  assert.equal(await a.done,0,a.log.err)
  const outcome=await b.done
  if(code){assert.notEqual(outcome,0);assert.match(b.log.err,new RegExp(code))}
  else {assert.equal(outcome,0,b.log.err);assert.ok(b.log.out.split('\n').includes(success))}
}
const body=notes=>JSON.stringify({spot_id:spot,started_at:'2026-12-13T00:00:00Z',ended_at:'2026-12-13T01:00:00Z',
  session_timezone:'Asia/Seoul',board_name:null,overall_rating:3,wave_rating:3,crowd_level:3,notes})
try {
  sql("insert into auth.users(id) values ('"+owner+"'); insert into surf_spots(id,user_id,name,timezone) values ('"+spot+"','"+owner+"','Concurrency beach','Asia/Seoul');")
  const draft="public.create_journal_draft('"+creation+"','{\"form\":{\"notes\":\"original\"}}')"
  await compete("select "+draft+"; select 'ready'","select case when "+draft+"->>'revision'='1' then 'same' end",{success:'same'})
  const draftId=sql("select id from journal_drafts where user_id='"+owner+"'")
  assert.match(draftId,/^[\da-f-]{36}$/)
  await compete("select public.save_journal_draft('"+draftId+"',1,'{\"form\":{\"notes\":\"newer\"}}'); select 'ready'",
    "select public.delete_journal_draft('"+draftId+"',1)",{code:'PWL05'})
  assert.equal(sql("select payload->'form'->>'notes' from journal_drafts where id='"+draftId+"'"),'newer')
  const begin="begin; set local role authenticated; select set_config('request.jwt.claim.sub','"+owner+"',true); "
  sql(begin+"select public.save_surf_journal('"+session+"','"+session+"',true,'"+body('original')+"',null,null,null,null); commit;")
  const edit=(id,note,height)=>"public.save_surf_journal_v2('"+id+"','"+session+"',false,'"+body(note)+"','{\"wave_height\":"+height+"}',null,null,null,1)"
  const a=edit(randomUUID(),'first edit',1.2),b=edit(randomUUID(),'second edit',2.2)
  await compete("select "+a+"; select 'ready'","select "+b,{code:'PWL06'})
  assert.equal(sql("select notes||':'||revision||':'||wave_height from surf_sessions join surf_session_conditions on id=session_id where id='"+session+"'"),'first edit:2:1.2')
  const replay=sql(begin+"select "+a+"->>'replayed'; commit;")
  assert.match(replay,/\ntrue\nCOMMIT$/)
  console.log('Versioned concurrency: one draft per key, stale delete preserved updated draft, stale journal edit preserved both note and environment, retry confirmed.')
} finally {
  for(const child of active)child.stdin.end('rollback;\n')
  sql("delete from auth.users where id='"+owner+"';")
}
