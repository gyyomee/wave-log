import assert from 'node:assert/strict'
import test from 'node:test'

test('forecast fallback keeps the original retrieval time, is stale-labeled, and is account scoped',async t=>{
  const stored=new Map()
  t.mock.module('../src/offline/store.js',{namedExports:{
    readContext:async(owner,id)=>stored.get(owner+':'+id),
    cacheContext:async(owner,id,value)=>stored.set(owner+':'+id,{value}),
  }})
  const {createForecastClient}=await import('../src/services/recommendationForecast.js')
  const now=Date.parse('2026-12-14T00:00:00Z'),point={latitude:14,longitude:120,timezone:'Asia/Manila'}
  const get=async url=>{
    const marine=url.includes('marine-api')
    const values=marine?{wave_height:0.9,wave_period:9}:{wind_speed_10m:6}
    return Response.json({...point,hourly_units:marine?{time:'unixtime',wave_height:'m',wave_period:'s'}:{time:'unixtime',wind_speed_10m:'kn'},
      hourly:{time:[now/1000],...Object.fromEntries(Object.entries(values).map(([name,value])=>[name,[value]]))}})
  }
  const first=createForecastClient('a',{persistent:true,clock:()=>now,fetcher:get})
  const original=await first.load({...point,user_id:'a'})
  assert.equal(original.fetchedAt,new Date(now).toISOString())
  const down=async()=>{throw new Error('offline')}
  const same=createForecastClient('a',{persistent:true,clock:()=>now+86400000,fetcher:down})
  const cached=await same.load({...point,user_id:'a'})
  assert.equal(cached.cachedOffline,true)
  assert.equal(cached.fetchedAt,original.fetchedAt)
  assert.deepEqual(cached.hourly,original.hourly)
  assert.deepEqual(await same.load({...point,user_id:'a'}),cached,'a second visit during error cooldown still shows the saved forecast')
  const another=createForecastClient('b',{persistent:true,clock:()=>now+86400000,fetcher:down})
  await assert.rejects(another.load({...point,user_id:'b'}))
  for(const client of [first,same,another])client.clear()
})
