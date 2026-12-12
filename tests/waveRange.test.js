import test from 'node:test'
import assert from 'node:assert/strict'
import {waveRange,compareWaveRange,createWaveRangeStore} from '../src/preferences/waveRange.js'

test('ranges allow optional bounds, exact endpoints and reject invalid input',()=>{
  assert.deepEqual(waveRange('',''),{min:null,max:null})
  assert.deepEqual(waveRange('0','1.25'),{min:0,max:1.25})
  for(const [a,b] of [[-1,2],[3,2],[NaN,2],[0,Infinity],[false,1],['abc',null]])assert.throws(()=>waveRange(a,b))
  assert.equal(compareWaveRange(1,waveRange(1,null)),'inside')
  assert.equal(compareWaveRange(2,waveRange(null,1)),'outside')
  assert.equal(compareWaveRange(null,waveRange(null,1)),'unknown')
})

test('missing schema and expired auth explain why drafts cannot be persisted',async()=>{
  let error='42703',writes=0
  const store=createWaveRangeStore({
    load:async()=>{if(error)throw Object.assign(Error(),{code:error});return null},
    save:async()=>{writes++;throw Object.assign(Error(),{code:'PGRST204'})},
  })
  await store.load()
  assert.match(store.snapshot().error,/DB 업데이트/)
  await store.save(1,null);assert.equal(writes,0)
  error='UNAUTHENTICATED';await store.load()
  assert.match(store.snapshot().error,/로그인/)
  error=null;await store.load();await store.save(null,2)
  assert.equal(writes,1);assert.equal(store.snapshot().ready,false)
  assert.deepEqual(store.snapshot().range,{min:null,max:null})
})
test('range reload, failed load/save and reset preserve the wind setting and saved bounds',async()=>{
  let row={wind_speed_unit:'m/s',preferred_wave_min_m:.7,preferred_wave_max_m:1.4},writes=0,failLoad=true,failSave=false
  const api={load:async()=>{if(failLoad)throw Error();return row},save:async({min,max})=>{
    writes++;if(failSave)throw Error()
    return row={...row,preferred_wave_min_m:min,preferred_wave_max_m:max}
  }}
  const store=createWaveRangeStore(api)
  await store.load();await store.save(1,2);assert.equal(writes,0)
  failLoad=false;await store.load()
  assert.deepEqual(store.snapshot().range,{min:.7,max:1.4})
  assert.equal(await store.save(3,2),false);assert.equal(writes,0)
  failSave=true;assert.equal(await store.save(1,2),false)
  assert.deepEqual(store.snapshot().range,{min:.7,max:1.4})
  failSave=false;await store.save(null,2)
  const reopened=createWaveRangeStore(api);await reopened.load()
  assert.deepEqual(reopened.snapshot().range,{min:null,max:2})
  await reopened.save(null,null)
  assert.equal(row.wind_speed_unit,'m/s')
  assert.deepEqual(reopened.snapshot().range,{min:null,max:null})
  failLoad=true;await reopened.load()
  assert.equal(reopened.snapshot().ready,false)
  const before=writes
  assert.equal(await reopened.save(1,2),false);assert.equal(writes,before)
})

test('range service sends only range fields and rejects requests for a changed account',async t=>{
  let userId='a',writes=0
  const client={from(table){
    assert.equal(table,'user_preferences')
    return {
      select(columns){
        assert.equal(columns,'preferred_wave_min_m,preferred_wave_max_m')
        return {eq(column,id){assert.deepEqual([column,id],['user_id','a']);return {maybeSingle:async()=>({data:null,error:null})}}}
      },
      upsert(payload,options){
        writes++
        assert.deepEqual(payload,{user_id:'a',preferred_wave_min_m:0,preferred_wave_max_m:2})
        assert.equal(options.onConflict,'user_id')
        return {select(){return {single:async()=>({data:payload,error:null})}}}
      },
    }
  }}
  const access=await import('../src/services/dataAccess.js')
  t.mock.module('../src/services/dataAccess.js',{namedExports:{...access,authenticatedClient:async()=>({client,userId})}})
  const {getWaveRange,saveWaveRange}=await import('../src/services/userPreferences.js')
  assert.equal(await getWaveRange('a'),null)
  await saveWaveRange('a',{min:0,max:2})
  userId='b'
  await assert.rejects(getWaveRange('a'),{code:'AUTH_CHANGED'})
  await assert.rejects(saveWaveRange('a',{min:0,max:2}),{code:'AUTH_CHANGED'})
  assert.equal(writes,1)
})
