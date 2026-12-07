import test from 'node:test'
import assert from 'node:assert/strict'
import {recordRouteState} from '../src/journal/routeState.js'
import {parseMarine,requestFor} from '../src/services/marineApi.js'
import {parseConditions,fetchConditionSnapshot} from '../src/services/conditionApi.js'
import {fetchConditionJson} from '../src/services/conditionApi.js'
import {createForecastClient} from '../src/services/recommendationForecast.js'
import {serializeTides} from '../src/journal/tides.js'
test('missing edit/detail records cannot become new journals, including failed initial loading',()=>{
  for(const page of ['edit','detail']){
    assert.equal(recordRouteState(page,true,'',null),'loading')
    assert.equal(recordRouteState(page,false,'offline',null),'error')
    assert.equal(recordRouteState(page,false,'',null),'missing')
    assert.equal(recordRouteState(page,false,'',{id:'existing'}),'ready')
  }
  assert.equal(recordRouteState('add',false,'',null),null)
})
test('new API values without explicit units are rejected; missing values stay missing',()=>{
  const session={started_at:'2026-12-03T00:00Z',ended_at:'2026-12-03T01:00Z'},point={latitude:1,longitude:1},request=requestFor(session,point,Date.parse(session.ended_at))
  const time=Date.parse(session.started_at)/1000
  assert.throws(()=>parseMarine({hourly:{time:[time],wave_height:[1]}},request,session),/단위/)
  assert.throws(()=>parseConditions({hourly:{time:[time],temperature_2m:[20]}},{temperature_2m:'air_temperature'}),/단위/)
  assert.equal(parseMarine({hourly:{time:[time],wave_height:[null]}},request,session).length,0)
  assert.equal(parseConditions({hourly:{time:[time],temperature_2m:[null]}},{temperature_2m:'air_temperature'}).length,0)
})
test('empty API coverage and request failure remain distinguishable without provider diagnostics',async()=>{
  const session={id:'qa-empty',started_at:'2026-12-03T00:00Z',ended_at:'2026-12-03T01:00Z'}
  const fetcher=async url=>url.includes('marine-api')?{ok:true,json:async()=>({hourly:{time:[]}})}:{ok:false,status:503}
  const result=await fetchConditionSnapshot(session,{latitude:2,longitude:2},{fetcher,now:Date.parse(session.ended_at)})
  assert.deepEqual(result.unavailable,['파도','수온'])
  assert.equal(result.errors.length,1);assert.match(result.errors[0],/날씨/)
  assert.ok(!result.errors[0].includes('503'))
  assert.equal(result.values.wave_height.value,null)
})
test('owner cancellation aborts pending fetch and an already aborted owner makes no request',async()=>{
  const owner=new AbortController();let calls=0,signal
  const fetcher=async(_url,options)=>{calls++;signal=options.signal;return new Promise((_resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError'))))}
  const scoped=url=>fetchConditionJson(url,fetcher,owner.signal),pending=scoped('https://fixture.invalid')
  owner.abort()
  await assert.rejects(pending,{name:'AbortError'});assert.equal(signal.aborted,true)
  await assert.rejects(scoped('https://fixture.invalid'),{name:'AbortError'});assert.equal(calls,1)
})
test('partial forecast failures retry after short TTL rather than staying cached for an hour',async()=>{
  let now=Date.parse('2026-12-03T00:00:00Z'),calls=0
  const client=createForecastClient('u',{clock:()=>now,fetcher:async url=>{
    calls++;if(url.includes('marine-api'))return {ok:false,status:503}
    return {ok:true,json:async()=>({timezone:'Asia/Seoul',hourly_units:{time:'unixtime',wind_speed_10m:'kn',wind_direction_10m:'°',temperature_2m:'°C'},hourly:{time:[Math.floor(now/3600000)*3600],wind_speed_10m:[10],wind_direction_10m:[0],temperature_2m:[20]}})}
  }})
  const spot={user_id:'u',latitude:36,longitude:126,timezone:'Asia/Seoul'}
  const initial=await client.load(spot);assert.equal(initial.errors.length,1);assert.ok(!initial.errors[0].includes('503'));assert.equal(calls,2)
  now+=61000;await client.load(spot);assert.equal(calls,2)
  now+=300000;await client.load(spot);assert.equal(calls,4)
  client.clear()
})
test('tides preserve overseas and repeated DST instants, reject nonexistent local times',()=>{
  const tide={id:'fixture',type:'low',source:'manual',date:'2026-11-01',time:'01:30',timezone:'America/New_York',height_cm:0}
  for(const occurred_at of ['2026-11-01T05:30:00Z','2026-11-01T06:30:00Z']){
    const event={...tide,occurred_at},before=JSON.stringify(event)
    assert.equal(serializeTides([event])[0].occurred_at,occurred_at);assert.equal(JSON.stringify(event),before)
  }
  assert.throws(()=>serializeTides([{...tide,date:'2026-03-08',time:'02:30'}]),/존재하지/)
  assert.equal(serializeTides([{...tide,timezone:'Asia/Manila',date:'2026-12-03',time:'00:15'}])[0].occurred_at,'2026-12-02T16:15:00.000Z')
})

test('cancellation still interrupts a response after headers while reading JSON',async()=>{
  const owner=new AbortController();let reading
  const started=new Promise(resolve=>{reading=resolve})
  const fetcher=async(_url,{signal})=>({ok:true,json:()=>new Promise((_resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(new DOMException('Stopped','AbortError')),{once:true});reading()
  })})
  const pending=fetchConditionJson('https://fixture.invalid',fetcher,owner.signal)
  await started;owner.abort();await assert.rejects(pending,{name:'AbortError'})
})
