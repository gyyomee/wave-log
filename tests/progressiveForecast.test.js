import test from 'node:test'
import assert from 'node:assert/strict'
import {personalSamples,personalAssessment,comparableConditions,preferenceReasons,preferredSlots,estimatePreference} from '../src/recommendations/progressive.js'
import {forecastEvaluation} from '../src/recommendations/forecastEvaluation.js'
import {assessEnvironment} from '../src/recommendations/environment.js'
import {fromKnots} from '../src/lib/windUnits.js'

const now=Date.parse('2026-12-12T00:00:00Z'),target={spotIds:['a'],latitude:37,longitude:128}
const calm={wave_height:1.1,wave_period:10,wind_speed_kn:5}
const session=(id,{rating=5,intent='modified',spotId='a',user='owner',height=1.1,period=10,board='롱보드',day=5,conditions={}}={})=>({
  id,user_id:user,spot_id:spotId,spot:{id:spotId,user_id:user,name:'저장 스팟 '+spotId},
  wave_rating:rating,board_name:board,session_timezone:'Asia/Seoul',
  started_at:'2026-12-'+String(day).padStart(2,'0')+'T00:00:00Z',ended_at:'2026-12-'+String(day).padStart(2,'0')+'T01:00:00Z',
  conditions:{wave_height:height,wave_period:period,wind_speed:5,manual_fields:['wave_height','wave_period','wind_speed'],rating_intent:{wave_rating:intent},...conditions},
})
const samples=rows=>personalSamples(rows,'owner',now).samples
const estimate=(rows,forecast=calm,options={})=>personalAssessment(forecast,target,samples(rows),{now,...options})
test('same-spot intervals explain real evidence gaps without confusing low with insufficient',()=>{
  const history=Array.from({length:4},(_,i)=>session('low'+i,{rating:1}))
  assert.equal(estimate(history).preference,'low')
  assert.deepEqual(estimate(history).diagnostics.codes,[])
  for(const [forecast,code] of [
    [{...calm,wave_period:false},'forecast_conditions_missing'],
    [{...calm,wind_speed_kn:40},'no_relevant_matches'],
    [{...calm,wave_height:4},'no_relevant_matches'],
  ])assert.deepEqual(estimate(history,forecast).diagnostics.codes,[code])
  const sparse=estimate(history.slice(0,2))
  assert.deepEqual(sparse.diagnostics.minimum,{count:4,effective:3,mass:1.5})
  assert.equal(sparse.estimate.evidence.count,2)
  assert.equal(sparse.matches.length,2)
  assert.match(preferenceReasons(sparse)[0],/2개.*최소 4개/)
  assert.equal(estimate([]).diagnostics.codes[0],'no_eligible_history')
  assert.equal(estimate([session('missing',{height:null})],calm,{historyCounts:{incompatible:1}}).diagnostics.codes[0],'history_conditions_unavailable')
  const weights=[1,.1,.1,.1]
  const pooled=estimatePreference(weights.map((weight,i)=>({weight,local:i<2,sample:{rating:5}})))
  assert.deepEqual(pooled.gaps,['low_effective_sample','low_weight'])
  assert.ok(Math.abs(pooled.evidence.effective-(1.3**2/1.03))<1e-10)
  assert.equal(pooled.rating,null)
})
test('history uses only owner, one representative saved sample per session and intentional ratings',()=>{
  const rows=[session('manual',{rating:1,intent:'confirmed',conditions:{api_values:{wave_height:{value:4}}}}),
    session('default',{rating:3,intent:'default'}),session('legacy',{intent:'legacy'}),session('foreign',{user:'other'}),
    session('invalid',{height:null,conditions:{swell_height:1,swell_period:9}}),session('future',{day:14})]
  const before=JSON.stringify(rows)
  const data=personalSamples([...rows,rows[0]],'owner',now)
  assert.deepEqual(data.counts,{total:5,valid:1,default:1,unknown:1,incompatible:1})
  assert.equal(data.samples[0].values.wave_height,1.1)
  assert.equal(data.samples[0].values.wind_speed,fromKnots(5));assert.equal(data.samples[0].rating,1)
  assert.equal(JSON.stringify(rows),before)
})
test('zero history can display explicit preferences; one match does not produce a learned estimate',()=>{
  assert.equal(estimate([],calm,{range:{min:1,max:2}}).explicit,'inside')
  assert.equal(estimate([]).preference,'insufficient')
  const one=estimate([session('x')])
  assert.equal(one.preference,'insufficient');assert.equal(one.matches[0].sample.id,'x')
  assert.equal(one.matches[0].windCompared,true)
  assert.equal(estimate([session('x')],{...calm,wind_speed_kn:null}).matches[0].windCompared,false)
  assert.equal(estimate([session('x')],{wave_height:null,wave_period:10}).matches.length,0)
  assert.equal(estimate([session('x')],{wave_height:4,wave_period:20}).matches.length,0)
})
test('sparse local evidence grows gradually against a disjoint global reference; low ratings contribute',()=>{
  const global=Array.from({length:6},(_,i)=>session('g'+i,{spotId:'b',rating:5}))
  const local=Array.from({length:6},(_,i)=>session('l'+i,{rating:1}))
  const noLocal=estimate(global),one=estimate([...global,local[0]]),many=estimate([...global,...local])
  assert.equal(noLocal.preference,'high');assert.equal(noLocal.estimate.global.count,6)
  assert.equal(one.estimate.local.count,1);assert.equal(one.estimate.global.count,6)
  assert.deepEqual(one.matchCounts,{total:7,sameSpot:1,crossSpot:6})
  assert.equal(one.matches.length,4)
  assert.ok(many.estimate.localWeight>one.estimate.localWeight)
  assert.ok(many.estimate.rating<one.estimate.rating)
  assert.ok(one.matches.some(x=>x.sample.rating===1));assert.ok(one.matches.some(x=>x.sample.rating===5))
  assert.equal(new Set(one.matches.map(x=>x.sample.id)).size,one.matches.length)
  assert.equal(estimate([...global,...local],calm,{range:{min:2,max:3}}).explicit,'outside')
  assert.equal(estimate(global,calm,{range:{min:2,max:3}}).conflict,true)
})
test('joint neighborhoods preserve two preferred regimes and board-specific evidence must qualify',()=>{
  const rows=[...Array.from({length:5},(_,i)=>session('small'+i,{height:.6,period:6})),
    ...Array.from({length:5},(_,i)=>session('big'+i,{height:2.7,period:16,board:'숏보드'}))]
  assert.equal(estimate(rows,{...calm,wave_height:.6,wave_period:6}).preference,'high')
  assert.equal(estimate(rows,{...calm,wave_height:2.7,wave_period:16},{board:'숏보드'}).estimate.boardMode,true)
  assert.equal(estimate(rows,{...calm,wave_height:2.7,wave_period:16},{board:'롱보드'}).estimate.boardFallback,true)
  assert.equal(estimate(rows,{...calm,wave_height:1.65,wave_period:11}).preference,'insufficient')
})
test('wind direction and swell components never leak into transferable metrics; general assessment stays independent',()=>{
  const sample=samples([session('s')])[0]
  assert.deepEqual(comparableConditions({...calm,swell_direction:90,wind_direction:180},sample),comparableConditions({...calm,swell_direction:270,wind_direction:0},sample))
  assert.ok(comparableConditions(calm,{...sample,values:{...sample.values,wind_speed:null}}).coverage<1)
  const extreme={...calm,wind_speed_kn:26}
  const history=Array.from({length:5},(_,i)=>session('s'+i,{conditions:{wind_speed:26}}))
  assert.equal(estimate(history,extreme).preference,'high')
  assert.equal(assessEnvironment(extreme).status,'poor')
})
test('evaluation approximates rankings and errors on identical held-out rows without future or held-out spot training',()=>{
  const old=Array.from({length:5},(_,i)=>session('old'+i,{spotId:'b',day:3,rating:4}))
  const held=[session('test1',{day:10,rating:5}),session('test2',{day:11,rating:2})]
  const since=Date.parse('2026-12-09T00:00:00Z')
  const result=forecastEvaluation(samples([...old,...held]),{since,holdoutSpot:'a'})
  assert.equal(result.compared,2)
  assert.equal(result.metrics.mean.mae,1.5)
  assert.equal(result.metrics.mean.pairAgreement,.5)
  assert.equal(result.coverage.personal,2)
  assert.deepEqual(result.strata.unvisited,{eligible:2,estimated:2})
  const withoutHistory=forecastEvaluation(samples(held),{since})
  assert.equal(withoutHistory.compared,0)
  assert.deepEqual(withoutHistory.coverage,{personal:0,general:2,mean:0,legacy:0})
})

test('equally similar low and mixed ratings produce preference grades, not similarity grades',()=>{
  const negative=Array.from({length:5},(_,i)=>session('n'+i,{rating:1}))
  const positive=Array.from({length:5},(_,i)=>session('p'+i,{rating:5}))
  const low=estimate(negative),mixed=estimate([...negative,...positive])
  assert.equal(low.preference,'low');assert.equal(low.average,1)
  assert.equal(mixed.preference,'moderate');assert.equal(mixed.average,3)
  assert.equal(mixed.estimate.disagreement,true)
  assert.match(preferenceReasons(mixed).join(' '),/평가가 엇갈립니다/)
  assert.match(preferenceReasons(mixed).join(' '),/10개 기록은 풍속/)
  assert.doesNotMatch(preferenceReasons(estimate(positive,{...calm,wind_speed_kn:null})).join(' '),/풍속 차이도 비교/)
  assert.equal(estimate(negative,calm,{range:{min:1,max:2}}).conflict,true)
  const rows=[{sampled_at:'a',environment:{status:'good'},personal:estimate(positive)},
    {sampled_at:'b',environment:{status:'poor'},personal:estimate(positive)},
    {sampled_at:'c',environment:{status:'good'},personal:low}]
  assert.deepEqual(preferredSlots(rows).map(row=>row.sampled_at),['a'])
})
test('offline legacy baseline can use saved directions without affecting personal preference',()=>{
  const old=Array.from({length:5},(_,i)=>session('old'+i,{day:3,conditions:{wind_direction:0,swell_direction:0}}))
  const target=session('target',{day:10,conditions:{wind_direction:180,swell_direction:180}})
  const since=Date.parse('2026-12-09T00:00:00Z'),rows=[...old,target]
  const withoutDirections=forecastEvaluation(samples(rows),{since})
  const withDirections=forecastEvaluation(personalSamples(rows,'owner',now,{includeLegacyDirections:true}).samples,{since})
  assert.equal(withDirections.legacyComparison.compared,1)
  assert.deepEqual(withDirections.metrics,withoutDirections.metrics)
  assert.ok(withDirections.legacyComparison.metrics.legacy.mae>withoutDirections.legacyComparison.metrics.legacy.mae)
})
