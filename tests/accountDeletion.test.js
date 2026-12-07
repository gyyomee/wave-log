import test from 'node:test'
import assert from 'node:assert/strict'
import {createDeletionHandler,kakaoSubject} from '../supabase/functions/delete-account/handler.js'
import {clearDeletedAccount} from '../src/auth/deletedAccount.js'
const time=Date.parse('2026-12-02T00:00:00Z')
const user={id:'fixture-a',last_sign_in_at:new Date(time).toISOString(),identities:[{provider:'kakao',identity_data:{sub:'123456',provider_id:'123456'}}]}
const env={ACCOUNT_DELETION_ENABLED:'true',SUPABASE_URL:'https://test.invalid',SUPABASE_ANON_KEY:'fixture-public',SUPABASE_SERVICE_ROLE_KEY:'fixture-admin',KAKAO_ADMIN_KEY:'fixture-kakao'}
const request=(body={confirmation:'회원 탈퇴'},origin='http://127.0.0.1:5174',method='POST',token='fixture')=>new Request('https://test.invalid/delete-account',{method,headers:{origin,...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},...(method==='POST'?{body:JSON.stringify(body)}:{})})
function fixture(options={}) {
  const calls=[],settings={...env,...options.env}
  const run=createDeletionHandler({env:k=>settings[k],now:()=>time,uuid:()=> 'attempt',createClient:(url,key)=>{
    calls.push(['client',key])
    return {auth:{getUser:async token=>{calls.push(['auth',token]);return {data:{user:options.user===undefined?user:options.user},error:options.authError}},admin:{deleteUser:async(id,soft)=>{calls.push(['delete',id,soft]);if(options.deleteThrows)throw Error('uncertain');return {data:{user:options.deleteUnknown?null:{id}},error:options.deleteError}}}},rpc:async(name,args)=>{
      calls.push(['step',args.p_step,args.p_user_id,args.p_subject])
      if(options.stepError===args.p_step)return {error:{message:options.code}}
      return {data:args.p_step==='begin'?!!options.unlinked:true}
    }}
  },fetcher:async(url,init)=>{
    calls.push(['unlink',url,init.headers.Authorization,init.body.get('target_id'),init.body.get('target_id_type')])
    if(options.unlinkThrows)throw Error('timeout')
    return Response.json(options.unlinkBody || {id:123456},{status:options.unlinkStatus || 200})
  }})
  return {run,calls}
}
test('deletion preflight permits local/Pages origins without auth or unlink and rejects foreign origins',async()=>{
  const {run,calls}=fixture()
  for(const origin of ['http://localhost:5173','http://localhost:5174','http://127.0.0.1:5173','http://127.0.0.1:5174','https://gyyomee.github.io']){
    const r=await run(request(undefined,origin,'OPTIONS',null))
    assert.equal(r.status,204);assert.equal(r.headers.get('access-control-allow-origin'),origin)
    for(const header of ['authorization','apikey','content-type','x-client-info'])assert.ok(r.headers.get('access-control-allow-headers').includes(header))
  }
  assert.equal((await run(request(undefined,'https://evil.invalid','OPTIONS'))).status,403)
  assert.equal(calls.length,0)
})
test('explicit confirmation, verified auth, recent login and server secrets are required before any mutation',async()=>{
  for(const [opts,body,token,code] of [
    [{},{confirmation:'회원 탈퇴',user_id:'victim'},'fixture','CONFIRM_REQUIRED'],
    [{},{confirmation:'no'},'fixture','CONFIRM_REQUIRED'],
    [{},null,'fixture','CONFIRM_REQUIRED'],
    [{},undefined,null,'UNAUTHENTICATED'],
    [{user:null},undefined,'fixture','UNAUTHENTICATED'],
    [{env:{KAKAO_ADMIN_KEY:''}},undefined,'fixture','NOT_CONFIGURED'],
    [{env:{SUPABASE_SERVICE_ROLE_KEY:''}},undefined,'fixture','NOT_CONFIGURED'],
    [{env:{ACCOUNT_DELETION_ENABLED:'false'}},undefined,'fixture','DELETION_DISABLED'],
    [{user:{...user,last_sign_in_at:'2026-01-01T00:00Z'}},undefined,'fixture','REAUTH_REQUIRED'],
    [{user:{...user,identities:[],user_metadata:{provider_id:'victim'}}},undefined,'fixture','IDENTITY_REVIEW_REQUIRED'],
  ]){
    const {run,calls}=fixture(opts),r=await run(request(body,undefined,'POST',token))
    assert.equal((await r.json()).code,code)
    assert.equal(r.headers.get('access-control-allow-origin'),'http://127.0.0.1:5174')
    assert.ok(!calls.some(c=>['step','unlink','delete'].includes(c[0])))
  }
})
test('Kakao identity comes only from validated identities and never editable profile metadata',()=>{
  assert.equal(kakaoSubject(user),'123456')
  assert.equal(kakaoSubject({...user,identities:[{provider:'kakao',identity_data:{sub:'1',provider_id:'2'}}]}),null)
  assert.equal(kakaoSubject({...user,identities:[...user.identities,{provider:'email'}]}),null)
  assert.equal(kakaoSubject({...user,identities:[{provider:'kakao',identity_data:{sub:123456}}]}),null)
})
test('storage, unknown FK and concurrent-operation failures stop before Kakao unlink',async()=>{
  for(const code of ['STORAGE_REVIEW_REQUIRED','SCHEMA_REVIEW_REQUIRED','DELETION_BUSY']){
    const {run,calls}=fixture({stepError:'begin',code})
    assert.equal((await (await run(request())).json()).code,code)
    assert.ok(!calls.some(c=>['unlink','delete'].includes(c[0])))
  }
})
test('Kakao unlink failure or ambiguous reply never deletes Auth or treats not-linked as success',async()=>{
  for(const opts of [{unlinkStatus:401},{unlinkBody:{id:999}},{unlinkThrows:true},{unlinkStatus:400,unlinkBody:{code:-101}},{unlinkBody:{id:1e30}}]){
    const {run,calls}=fixture(opts)
    assert.equal((await (await run(request())).json()).code,'UNLINK_FAILED')
    assert.ok(!calls.some(c=>c[0]==='delete'))
    assert.ok(calls.some(c=>c[0]==='step'&&c[1]==='release'))
  }
})
test('verified unlink is checkpointed before Admin deletion; checkpoint failure cannot delete app data',async()=>{
  const {run,calls}=fixture({stepError:'unlinked',code:'offline'})
  assert.equal((await (await run(request())).json()).code,'CHECKPOINT_FAILED')
  assert.ok(!calls.some(c=>c[0]==='delete'))
})
test('partial failure is explicit and retry skips previously confirmed unlink',async()=>{
  const failed=fixture({deleteError:{message:'database error'}})
  assert.equal((await (await failed.run(request())).json()).code,'AUTH_DELETE_FAILED')
  assert.ok(failed.calls.some(c=>c[0]==='step'&&c[1]==='unlinked'))
  const retry=fixture({unlinked:true})
  assert.deepEqual(await (await retry.run(request())).json(),{deleted:true})
  assert.ok(!retry.calls.some(c=>c[0]==='unlink'))
  const unknown=fixture({deleteUnknown:true})
  assert.equal((await (await unknown.run(request())).json()).code,'DELETE_UNCERTAIN')
  const uncertain=fixture({deleteThrows:true})
  assert.equal((await (await uncertain.run(request())).json()).code,'DELETE_UNCERTAIN')
})
test('success unlinks only the validated Kakao identity then hard-deletes only authenticated user',async()=>{
  const {run,calls}=fixture()
  assert.deepEqual(await (await run(request())).json(),{deleted:true})
  assert.deepEqual(calls.find(c=>c[0]==='unlink'),['unlink','https://kapi.kakao.com/v1/user/unlink','KakaoAK fixture-kakao','123456','user_id'])
  assert.deepEqual(calls.find(c=>c[0]==='delete'),['delete','fixture-a',false])
  assert.ok(calls.findIndex(c=>c[0]==='unlink')<calls.findIndex(c=>c[0]==='delete'))
  assert.ok(calls.filter(c=>c[0]==='step').every(c=>c[2]==='fixture-a'))
})
test('local logout and redirect follow confirmed deletion, with explicit failure when a session remains',async()=>{
  const calls=[]
  await clearDeletedAccount({signOut:async opts=>{calls.push(opts);return {error:null}}},()=>calls.push('clear'),()=>calls.push('redirect'))
  assert.deepEqual(calls,[{scope:'local'},'clear','redirect'])
  await assert.rejects(clearDeletedAccount({signOut:async()=>({error:Error('offline')}),getSession:async()=>({data:{session:{}}})},()=>assert.fail(),()=>assert.fail()),/offline/)
})
