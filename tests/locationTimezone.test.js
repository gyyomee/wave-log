import test from 'node:test'
import assert from 'node:assert/strict'
test('timezone resolution caches coordinates, rejects unknown zones, and pin refinement preserves the exact selected point',async t=>{
  t.mock.module('../src/services/placeSearch.js',{namedExports:{searchPlaces:async()=>[{name:'Approximate beach',latitude:1,longitude:2,region:'Bali',country:'ID',country_code:'ID',country_name:'Indonesia',timezone:'Asia/Jakarta'}]}})
  const {resolveTimezone,resolvePin}=await import('../src/services/locationTimezone.js')
  let calls=0
  const fetcher=async value=>{calls++;const url=new URL(value);assert.equal(url.searchParams.get('timezone'),'auto');return {ok:true,json:async()=>({timezone:'Asia/Makassar'})}}
  assert.equal(await resolveTimezone({latitude:-8.4,longitude:115.3},{fetcher}),'Asia/Makassar')
  assert.equal(await resolveTimezone({latitude:-8.4,longitude:115.3},{fetcher}),'Asia/Makassar')
  assert.equal(calls,1)
  assert.equal(await resolveTimezone({country:'KR'},{fetcher}),'Asia/Seoul');assert.equal(calls,1)
  await assert.rejects(()=>resolveTimezone({latitude:0,longitude:1},{fetcher:async()=>({ok:true,json:async()=>({timezone:'+08:00'})})}),/시간대/)
  t.mock.method(globalThis,'fetch',fetcher)
  const pin={latitude:-8.1234567,longitude:115.2345678}
  const selected=await resolvePin(pin,'Custom reef')
  assert.equal(selected.name,'Custom reef');assert.equal(selected.latitude,pin.latitude);assert.equal(selected.longitude,pin.longitude)
  assert.equal(selected.timezone,'Asia/Makassar');assert.equal(selected.search_provider,'manual')
  assert.equal(selected.external_place_id,null);assert.equal(selected.country_code,'ID')
})
