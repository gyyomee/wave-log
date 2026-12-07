import test from 'node:test'
import assert from 'node:assert/strict'
test('search cancellation removes stale work without evicting newer identical query cache',async t=>{
  const calls=[]
  const client={functions:{invoke:async(_name,{body,signal})=>new Promise((resolve,reject)=>{
    calls.push({body,signal,resolve})
    signal?.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true})
  })}}
  t.mock.module('../src/services/dataAccess.js',{namedExports:{authenticatedClient:async()=>({client,userId:'fixture'}),execute:fn=>fn()}})
  const {searchPlaces}=await import('../src/services/placeSearch.js')
  const a=new AbortController(),b=new AbortController()
  const first=searchPlaces('fixture','kakao',null,{signal:a.signal})
  await Promise.resolve();a.abort()
  const second=searchPlaces('fixture','kakao',null,{signal:b.signal})
  await assert.rejects(first,{name:'AbortError'})
  await Promise.resolve();assert.equal(calls.length,2)
  calls[1].resolve({data:{places:[{id:'new'}]}})
  assert.deepEqual(await second,[{id:'new'}])
  assert.deepEqual(await searchPlaces('fixture'),[{id:'new'}]);assert.equal(calls.length,2)
})
test('tide validation blocks incompatible production schema before caller writes a journal',async t=>{
  let valid=false,calls=0
  class DataAccessError extends Error{constructor(message,code){super(message);this.code=code}}
  t.mock.module('../src/services/dataAccess.js',{namedExports:{DataAccessError,authenticatedClient:async()=>({client:{rpc:async(name,args)=>{calls++;assert.equal(name,'wave_log_valid_tides');assert.ok(args.items.length);return {data:valid}}}}),result:async q=>(await q).data}})
  const {validateTidesForSave}=await import('../src/services/validateTides.js')
  await validateTidesForSave([]);assert.equal(calls,0)
  await assert.rejects(validateTidesForSave([{timezone:'Asia/Manila'}]),e=>e.code==='TIDE_VALIDATION_FAILED')
  valid=true;await validateTidesForSave([{timezone:'Asia/Manila'}])
})
