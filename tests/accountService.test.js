import test from 'node:test'
import assert from 'node:assert/strict'
test('frontend deletion sends confirmation only, rejects account changes and never reports an uncertain response as success',async t=>{
  let owner='a',response={data:{deleted:true}},calls=0
  class DataAccessError extends Error{constructor(message,code){super(message);this.code=code}}
  t.mock.module('../src/services/dataAccess.js',{namedExports:{DataAccessError,authenticatedClient:async()=>({userId:owner,client:{functions:{invoke:async(name,options)=>{
    calls++;assert.equal(name,'delete-account');assert.deepEqual(options.body,{confirmation:'회원 탈퇴'});return response
  }}}})}})
  const {requestAccountDeletion}=await import('../src/services/accountDeletion.js')
  await assert.rejects(requestAccountDeletion('a','no'),e=>e.code==='CONFIRM_REQUIRED');assert.equal(calls,0)
  owner='b';await assert.rejects(requestAccountDeletion('a','회원 탈퇴'),e=>e.code==='AUTH_CHANGED');assert.equal(calls,0)
  owner='a';assert.equal(await requestAccountDeletion('a','회원 탈퇴'),true)
  response={error:{context:Response.json({code:'UNLINK_FAILED',secret:'not-for-ui'})}}
  await assert.rejects(requestAccountDeletion('a','회원 탈퇴'),e=>e.code==='UNLINK_FAILED'&&!e.message.includes('not-for-ui'))
  response={data:{}}
  await assert.rejects(requestAccountDeletion('a','회원 탈퇴'),e=>e.code==='DELETE_UNCERTAIN')
})
