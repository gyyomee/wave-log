import test from 'node:test'
import assert from 'node:assert/strict'
import {assessEnvironment,directionSeparation} from '../src/recommendations/environment.js'
import {formatWind,fromKnots} from '../src/lib/windUnits.js'
import {transientLocation,forecastPin} from '../src/recommendations/forecastLocation.js'

const calm={sampled_at:'2026-12-12T12:00:00Z',wave_height:1.2,wave_period:10,swell_height:1,swell_period:11,wind_wave_height:.3,wind_speed_kn:4,wind_gust_kn:9,swell_direction:359}
const assess=patch=>assessEnvironment({...calm,...patch})
test('general environment works without any history and declines with unfavorable wind, size, period or gusts',()=>{
  const good=assess({})
  assert.equal(good.status,'good')
  assert.deepEqual(good,assess({}))
  for(const [patch,reason] of [
    [{wind_speed_kn:26},'strong_wind'],[{wave_height:0},'flat'],
    [{wave_height:4.5,wave_period:18,swell_height:4,swell_period:18},'large'],
    [{wind_speed_kn:8,wind_gust_kn:30},'strong_gust'],
  ]){
    const result=assess(patch)
    assert.equal(result.status,'poor');assert.ok(result.codes.includes(reason))
    assert.ok(result.score>=0 && result.score<=1)
  }
  assert.ok(assess({wave_period:4}).score<good.score)
  assert.ok(assess({wave_period:25}).score<good.score)
  assert.ok(!assess({wind_gust_kn:29}).codes.includes('weak_wind'))
  assert.ok(Math.abs(assess({wind_speed_kn:10.001}).score-assess({wind_speed_kn:9.999}).score)<.001)
})
test('unknowns remain unknown; legitimate zero and composition ratios are handled without NaN',()=>{
  assert.equal(assess({wind_speed_kn:null}).status,'insufficient')
  assert.equal(assess({wave_height:-1}).score,null)
  assert.equal(assess({wave_period:null}).score,null)
  assert.equal(assess({wave_height:0,wind_speed_kn:0}).features.h,0)
  const missing=assess({wind_gust_kn:null,wind_wave_height:null})
  assert.equal(missing.coverage.gust,false)
  assert.equal(missing.coverage.composition,false)
  assert.ok(missing.coverage.weight<1 && missing.codes.includes('gust_unknown'))
  assert.ok(missing.codes.includes('orientation_unknown'))
  assert.equal(missing.coverage.directionalAssessment,false)
  assert.equal(assess({swell_height:0,wind_wave_height:0}).features.swellContribution,null)
  assert.equal(assess({swell_height:0,wind_wave_height:1}).features.swellContribution,0)
  assert.ok(assess({swell_height:.4,wind_wave_height:1.1}).codes.includes('wind_wave'))
  assert.ok(assess({}).codes.includes('swell'))
  assert.equal(assess({swell_height:2,swell_period:10}).features.energyProxy,40)
})
test('mixed swell is explanatory only; comparison uses circular bearings and component strengths',()=>{
  assert.equal(directionSeparation(359,1),2)
  assert.equal(directionSeparation(null,30),null)
  assert.ok(!assess({}).codes.includes('mixed'))
  const same=assess({secondary_swell_height:.8,secondary_swell_period:10,secondary_swell_direction:1})
  const mixed=assess({secondary_swell_height:.8,secondary_swell_period:10,secondary_swell_direction:90})
  assert.ok(!same.codes.includes('mixed'));assert.ok(mixed.codes.includes('mixed'))
  assert.equal(same.score,mixed.score)
})
test('prior wind uses only distinct earlier instants within three hours; display-unit changes have no effect',()=>{
  const prior=(sampled_at,wind_speed_kn)=>({sampled_at,wind_speed_kn})
  const result=assessEnvironment(calm,{preceding:[
    prior('2026-12-12T08:00:00Z',35),prior('2026-12-12T09:00:00Z',16),prior('2026-12-12T11:00:00Z',20),
    prior(calm.sampled_at,100),prior('2026-12-12T13:00:00Z',100),
  ]})
  assert.equal(result.features.priorMean,18)
  assert.ok(result.codes.includes('prior_chop'));assert.ok(result.score<assess({}).score)
  assert.ok(!assessEnvironment(calm,{preceding:[prior('2026-12-12T13:00:00Z',50)]}).coverage.precedingWind)
  assert.equal(formatWind(fromKnots(calm.wind_speed_kn),'kts'),'4 kts')
  assert.equal(formatWind(fromKnots(calm.wind_speed_kn),'m/s'),'2.1 m/s')
  assert.deepEqual(assessEnvironment(calm),assess({}))
})
test('search results and map pins are transient and preserve exact point and independently validated timezone',async()=>{
  const point={latitude:-8.81874621,longitude:115.0889914}
  const selected=transientLocation({...point,id:'external',external:true,timezone:'Asia/Makassar',name:'해외',region:'발리'})
  assert.equal(selected.latitude,point.latitude);assert.equal(selected.longitude,point.longitude)
  assert.equal(selected.timezone,'Asia/Makassar')
  assert.deepEqual(selected.spotIds,[]);assert.ok(!Object.hasOwn(selected,'user_id'))
  assert.deepEqual(await forecastPin(point,'지도 위치'),{...point,id:JSON.stringify(['pin',point]),name:'지도 위치',external:true,search_provider:'manual'})
  assert.throws(()=>transientLocation({latitude:91,longitude:126}))
})
