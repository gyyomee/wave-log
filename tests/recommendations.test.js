import test from 'node:test'
import assert from 'node:assert/strict'
import { parseForecast, requestForecast, createForecastClient, forecastMappings } from '../src/services/recommendationForecast.js'
import { forecastDays, localParts, upcomingSlots } from '../src/recommendations/time.js'
import { journalLocations } from '../src/recommendations/locations.js'
import { preferenceHistory, preferenceProfile, scoreForecast, rankRecommendations, circularDistance, historicalTides } from '../src/recommendations/model.js'
import { fromKnots } from '../src/lib/windUnits.js'
import { journalRoute } from '../src/journal/useJournalRoute.js'
import { forecastRange, forecastState } from '../src/journal/forecast.js'
import { editTimestamp } from '../src/journal/timestampEdits.js'

const now=Date.parse('2026-11-22T00:00:00Z')
const spot={id:'s',user_id:'u',name:'Test beach',region:'Test region',latitude:37,longitude:126}
const values={wave_height:1,wave_period:9,wind_speed:fromKnots(10),wind_direction:359,swell_direction:1}
function body(kind,{times=[now/1000],timezone='Asia/Seoul'}={}) {
  const data={timezone,hourly:{time:times},hourly_units:{time:'unixtime'}}
  const units={wave_height:'m',wave_period:'s',swell_wave_direction:'°',sea_surface_temperature:'°C',wind_speed_10m:'kn',wind_direction_10m:'°',temperature_2m:'°C'}
  const vals={wave_height:1,wave_period:9,swell_wave_direction:1,sea_surface_temperature:17,wind_speed_10m:10,wind_direction_10m:359,temperature_2m:20}
  for(const api of Object.keys(forecastMappings[kind])) {data.hourly[api]=times.map(()=>vals[api]);data.hourly_units[api]=units[api]}
  return data
}
const response=data=>({ok:true,json:async()=>data})
const fetcher=async url=>response(body(new URL(url).hostname.startsWith('marine') ? 'marine' : 'weather'))
function session(id,extra={}) {
  return {session_timezone:'Asia/Seoul',id,user_id:'u',spot_id:'s',spot,started_at:'2026-11-01T00:00:00Z',ended_at:'2026-11-01T03:00:00Z',wave_rating:4,overall_rating:1,board_name:'My Board',conditions:{...values,wind_speed:10,manual_fields:Object.keys(values)},...extra}
}
const sessions=()=>Array.from({length:5},(_,i)=>session('r'+i))
const location={...spot,key:'test',spotIds:['s'],available:true}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' != '+b)

test('forecast retrieval uses two official free endpoints, seven days, timezone auto and explicit knots',async()=>{
  const urls=[]
  const result=await requestForecast(spot,{now,fetcher:async url=>{urls.push(new URL(url));return fetcher(url)}})
  assert.equal(urls.length,2)
  for(const url of urls) {assert.equal(url.searchParams.get('forecast_days'),'7');assert.equal(url.searchParams.get('timezone'),'auto');assert.equal(url.searchParams.get('timeformat'),'unixtime');assert.ok(!url.searchParams.has('apikey'))}
  assert.equal(urls[1].searchParams.get('wind_speed_unit'),'kn')
  assert.equal(result.timezone,'Asia/Seoul')
  assert.equal(result.hourly[0].wind_speed_kn,10)
  assert.equal(result.sources.weather.raw.hourly.wind_speed_10m[0],10)
  assert.equal(result.hourly[0].water_temperature,17)
  assert.equal(result.fetchedAt,new Date(now).toISOString())
})
test('forecast parsing rejects wrong/missing units, malformed timestamps, duplicate samples and mismatched lengths',()=>{
  for(const mutate of [
    b=>b.hourly_units.wave_height='ft',b=>delete b.hourly_units.wave_height,
    b=>b.hourly.time[0]='2026-11-22T00:00',b=>b.hourly.time[0]=now/1000-3*86400,
    b=>b.hourly.time[0]+=1,b=>b.hourly.wave_height[0]='1',
    b=>b.hourly.time.push(b.hourly.time[0]),b=>b.hourly.wave_height.push(1),
    b=>delete b.timezone,b=>b.timezone='Invalid/Zone',b=>b.hourly_units.time='iso8601',
  ]) {const b=body('marine');mutate(b);assert.throws(()=>parseForecast(b,'marine',now))}
  const b=body('weather');b.hourly_units.wind_speed_10m='m/s';assert.throws(()=>parseForecast(b,'weather',now),/단위/)
})
test('missing fields and zero remain distinct; raw hourly sources are never changed',()=>{
  const b=body('marine');delete b.hourly.sea_surface_temperature;delete b.hourly_units.sea_surface_temperature
  b.hourly.wave_height=[0];b.hourly.wave_period=[null]
  const before=JSON.stringify(b),parsed=parseForecast(b,'marine',now)
  assert.equal(parsed.hourly[0].wave_height,0);assert.equal(parsed.hourly[0].wave_period,null);assert.equal(parsed.hourly[0].water_temperature,null)
  assert.equal(JSON.stringify(b),before)
})
test('optional missing, invalid and zero fields remain distinguishable without losing core forecasts',()=>{
  const b=body('marine')
  b.hourly.swell_wave_height=[-1];b.hourly_units.swell_wave_height='m'
  b.hourly.secondary_swell_wave_period=[7,8];b.hourly_units.secondary_swell_wave_period='s'
  b.hourly.wind_wave_height=[0];b.hourly_units.wind_wave_height='m'
  b.hourly.swell_wave_period=[null];delete b.hourly.secondary_swell_wave_height
  const {hourly:[row],raw}=parseForecast(b,'marine',now)
  assert.equal(raw.hourly.swell_wave_height[0],-1)
  assert.equal(row.wave_height,1);assert.equal(row.wind_wave_height,0)
  assert.equal(row.swell_height,null);assert.equal(row.swell_period,null)
  assert.equal(row.fieldStatus.swell_height,'invalid');assert.equal(row.fieldStatus.secondary_swell_period,'invalid')
  assert.equal(row.fieldStatus.swell_period,'missing');assert.equal(row.fieldStatus.secondary_swell_height,'unavailable')
})
test('forecast joins real instants on fractional timezones and does not copy distant offshore values inland',async()=>{
  const hour=now/1000+1800
  const fetchFractional=async url=>{
    const marine=url.includes('marine-api')
    return response(body(marine?'marine':'weather',{timezone:'Australia/Adelaide',times:marine?[hour,hour+3600]:[hour+3600,hour+7200]}))
  }
  const {hourly}=await requestForecast({...spot,timezone:'Australia/Adelaide'},{now,fetcher:fetchFractional})
  assert.equal(hourly.length,3)
  assert.equal(hourly[0].wind_speed_kn,undefined);assert.equal(hourly[1].wind_speed_kn,10)
  assert.equal(hourly[1].wave_height,1);assert.equal(hourly[2].wave_height,undefined)
  const far=await requestForecast(spot,{now,fetcher:async url=>url.includes('marine-api')?
    response({...body('marine'),latitude:33,longitude:126}):fetcher(url)})
  assert.ok(far.marineGridKm>25);assert.ok(far.sources.marine.raw)
  assert.equal(far.hourly[0].wave_height,undefined)
  assert.equal(far.hourly[0].wind_speed_kn,10)
  assert.match(far.errors.join(' '),/격자가 너무 멉니다/)
})
test('partial endpoint failure does not fabricate waves or use mismatched timezones',async()=>{
  const result=await requestForecast(spot,{now,fetcher:async url=>url.includes('marine-api') ? {ok:false,status:503} : fetcher(url)})
  assert.equal(result.hourly[0].wave_height,undefined);assert.equal(result.errors.length,1)
  assert.equal(scoreForecast(result.hourly[0],{mode:'insufficient'}).status,'unavailable')
  const mismatched=await requestForecast(spot,{now,fetcher:async url=>response(body(url.includes('marine-api') ? 'marine' : 'weather',{timezone:url.includes('marine-api') ? 'Asia/Seoul' : 'Pacific/Honolulu'}))})
  assert.equal(mismatched.hourly[0].wind_speed_kn,undefined);assert.equal(mismatched.errors.length,1)
})
test('seven local calendar dates handle midnight, year boundary and distinct spot timezones',()=>{
  assert.deepEqual(forecastDays(Date.parse('2026-12-31T15:00:00Z'),'Asia/Seoul'),['2027-01-01','2027-01-02','2027-01-03','2027-01-04','2027-01-05','2027-01-06','2027-01-07'])
  assert.equal(forecastDays(now,'Pacific/Honolulu')[0],'2026-11-21')
  const hourly=Array.from({length:193},(_,i)=>({sampled_at:new Date(now-3600000+i*3600000).toISOString()}))
  const rows=upcomingSlots(hourly,'Asia/Seoul',now)
  assert.ok(rows.every(r=>Date.parse(r.sampled_at)>=now && Number(r.time.slice(0,2))%3===0 && r.date<='2026-11-28'))
  assert.equal(rows[0].time,'09:00');assert.equal(rows.at(-1).time,'21:00')
})
test('DST and fractional-offset locations use IANA local clocks without interpolation',()=>{
  const dstNow=Date.parse('2026-11-01T04:00:00Z')
  const rows=upcomingSlots(Array.from({length:12},(_,i)=>({sampled_at:new Date(dstNow+i*3600000).toISOString()})),'America/New_York',dstNow)
  assert.deepEqual(rows.slice(0,3).map(r=>r.sampled_at),['2026-11-01T04:00:00.000Z','2026-11-01T08:00:00.000Z','2026-11-01T11:00:00.000Z'])
  assert.equal(localParts('2026-11-22T03:30:00Z','Asia/Kolkata').time,'09:00')
  const fractional=[{sampled_at:'2026-11-22T03:00:00Z'},{sampled_at:'2026-11-22T03:30:00Z'}]
  assert.equal(upcomingSlots(fractional,'Asia/Kolkata',now).length,1)
})
test('locations only include owner journal spots, retain distinct IDs and preserve missing locations',()=>{
  const twin={...spot,id:'s2',name:' test  beach '},missing={...spot,id:'m',latitude:null},other={...spot,id:'o',user_id:'other'},unused={...spot,id:'unused'}
  const own=[session('1'),session('2',{spot_id:'s2',spot:twin}),session('3',{spot_id:'m',spot:missing}),session('4',{user_id:'other',spot_id:'o',spot:other})]
  const locations=journalLocations(own,[spot,twin,missing,other,unused],'u')
  assert.equal(locations.length,3);assert.equal(locations.find(l=>l.available).spotIds.length,1)
  assert.equal(new Set(locations.map(l=>l.label)).size,3)
  assert.equal(locations.find(l=>!l.available).id,'m')
  assert.deepEqual(journalLocations(own,[spot],''),[])
})
test('one session is one preference sample, with manual priority and exact canonical wind',()=>{
  const input=sessions(),copy=JSON.stringify(input),history=preferenceHistory([...input,input[0],session('foreign',{user_id:'other'})],'u')
  assert.equal(history.length,5)
  assert.equal(history[0].values.wave_height,1);close(history[0].values.wind_speed,fromKnots(10))
  assert.equal(history[0].rating,4);assert.equal(JSON.stringify(input),copy)
  const unknown=preferenceHistory([session('x',{conditions:{wave_height:1,wave_period:9,wind_speed:10}})],'u')[0]
  assert.equal(unknown.values.wind_speed,null)
})
test('timestamp overrides beat original API values and multiple snapshots never inflate rating counts',()=>{
  const s=session('t'),ctx=JSON.stringify([37,126,s.started_at,s.ended_at])
  const ranges=forecastRange(s.started_at,s.ended_at)
  let state=forecastState({context:ctx,condition_hourly:[{fields:['wave_height','wave_period'],metadata:{context:ctx},rows:[{sampled_at:s.started_at,wave_height:1,wave_period:9},{sampled_at:s.ended_at,wave_height:4,wave_period:4}]}]},ranges,ctx)
  state=editTimestamp(state,state._forecast[0],'wave_height',2,ctx)
  const result=preferenceHistory([{...s,conditions:state}],'u')
  assert.equal(result.length,1);assert.equal(result[0].values.wave_height,2)
})
test('circular directions respect north wrap, never use arithmetic direction averages',()=>{
  assert.equal(circularDistance(359,1),2);assert.equal(circularDistance(0,360),0);assert.equal(circularDistance(0,180),180)
  const profile=preferenceProfile(preferenceHistory(sessions(),'u'),location)
  const result=scoreForecast({...values,wind_direction:1,swell_direction:359},profile)
  assert.equal(result.status,'recommended');assert.ok(result.metrics.wind_direction.similarity>0.97)
  assert.equal(result.metrics.wind_direction.mean,null)
})
test('sparse and unrated histories cannot claim personalized ideal conditions',()=>{
  for(const history of [[],[session('one')],sessions().map(s=>({...s,wave_rating:null,overall_rating:5})),sessions().map(s=>({...s,wave_rating:3}))]) {
    const profile=preferenceProfile(preferenceHistory(history,'u'),location)
    const result=scoreForecast(values,profile)
    assert.equal(result.status,'insufficient');assert.equal(result.score,null)
  }
})
test('local history takes precedence, cross-location fallback is explicitly non-personalized and excludes directions',()=>{
  const other=sessions().map(s=>({...s,id:s.id+'other',spot_id:'elsewhere'}))
  const local=preferenceProfile(preferenceHistory([...sessions(),...other],'u'),location)
  assert.equal(local.mode,'local');assert.ok(local.references.every(r=>r.spotId==='s'))
  const general=preferenceProfile(preferenceHistory([...other,session('one')],'u'),location)
  assert.equal(general.mode,'general')
  const scored=scoreForecast(values,general)
  assert.equal(scored.status,'insufficient');assert.match(scored.reasons.join(' '),/다른 스팟/)
  assert.equal(scored.metrics.wind_direction,undefined)
})
test('board-specific recommendations require enough records and never infer equipment category',()=>{
  const history=preferenceHistory(sessions(),'u')
  assert.equal(preferenceProfile(history,location,'my board').mode,'board')
  const sparse=preferenceProfile(history,location,'Short sounding name')
  assert.equal(sparse.mode,'local');assert.equal(sparse.boardFallback,true)
  assert.match(scoreForecast(values,sparse).reasons.join(' '),/보드의 기록이 부족/)
})
test('ranking and reasons follow the same metric comparisons; missing wind caps recommendation',()=>{
  const profile=preferenceProfile(preferenceHistory(sessions(),'u'),location)
  const good=scoreForecast(values,profile),bad=scoreForecast({...values,wave_height:5,wave_period:1,wind_speed:20},profile)
  assert.equal(good.status,'recommended');assert.equal(good.support,5);assert.equal(bad.status,'low')
  assert.match(bad.reasons.join(' '),/다릅니다|짧습니다/)
  const noWind=scoreForecast({...values,wind_speed:null},profile)
  assert.equal(noWind.status,'moderate');assert.match(noWind.reasons.join(' '),/풍속 비교 자료/)
  const rows=[{location,sampled_at:'2026-11-23T00:00:00Z',result:bad},{location,sampled_at:'2026-11-23T03:00:00Z',result:good}]
  assert.equal(rankRecommendations(rows,'recommended')[0].result,good)
  assert.equal(rankRecommendations(rows,'time')[0].result,bad)
})
test('cache deduplicates coordinates and concurrent calls, expires hourly and throttles manual refresh',async()=>{
  let time=now,calls=0
  const client=createForecastClient('u',{clock:()=>time,fetcher:async url=>{calls++;return fetcher(url)}})
  const [a,b]=await Promise.all([client.load(spot),client.load({...spot,id:'alias'})])
  assert.equal(a,b);assert.equal(calls,2)
  await client.load(spot,{force:true});assert.equal(calls,2)
  time+=61000;await client.load(spot,{force:true});assert.equal(calls,4)
  await client.load(spot);assert.equal(calls,4)
  time+=3600001;await client.load(spot);assert.equal(calls,6)
  client.clear();await assert.rejects(client.load(spot))
})
test('cache never shares accounts and failures have a brief cooldown before retry',async()=>{
  let time=now,calls=0,fail=true
  const client=createForecastClient('u',{clock:()=>time,fetcher:async url=>{calls++;return fail ? {ok:false,status:429} : fetcher(url)}})
  await assert.rejects(client.load({...spot,user_id:'other'}));assert.equal(calls,0)
  await assert.rejects(client.load(spot));assert.equal(calls,2)
  await assert.rejects(client.load(spot,{force:true}));assert.equal(calls,2)
  time+=60001;await assert.rejects(client.load(spot));assert.equal(calls,2)
  fail=false;await client.load(spot,{force:true});assert.equal(calls,4)
  const second=createForecastClient('other',{clock:()=>time,fetcher:async url=>{calls++;return fetcher(url)}})
  await second.load({...spot,user_id:'other'});assert.equal(calls,6)
})
test('transient forecasts need an account, share pending work only in that client, and retry partials before the complete TTL',async()=>{
  let time=now,calls=0,partial=true
  const fetchWithFailure=async url=>{
    calls++
    return partial && url.includes('marine-api')?{ok:false,status:503}:fetcher(url)
  }
  const point={latitude:spot.latitude,longitude:spot.longitude}
  const client=createForecastClient('u',{clock:()=>time,fetcher:fetchWithFailure})
  await assert.rejects(createForecastClient(null,{fetcher:fetchWithFailure}).loadTransient(point))
  await assert.rejects(client.loadTransient({...point,user_id:'other'}))
  const [a,b]=await Promise.all([client.loadTransient(point),client.load(spot)])
  assert.equal(a,b);assert.equal(a.errors.length,1);assert.equal(calls,2)
  time+=301000;partial=false
  assert.equal((await client.loadTransient(point)).errors.length,0);assert.equal(calls,4)
  client.clear()
  await assert.rejects(client.loadTransient(point));assert.equal(calls,4)
})
test('cache refreshes a new local day and limits simultaneous location requests',async()=>{
  let time=Date.parse('2026-11-22T14:50:00Z'),active=0,max=0,calls=0
  const client=createForecastClient('u',{clock:()=>time,fetcher:async url=>{
    calls++;active++;max=Math.max(max,active);await new Promise(resolve=>setTimeout(resolve,5));active--
    return response(body(url.includes('marine-api')?'marine':'weather',{times:[Math.floor(time/3600000)*3600]}))
  }})
  await client.load(spot)
  time+=11*60000;await client.load(spot);assert.equal(calls,4)
  await Promise.all(Array.from({length:8},(_,i)=>client.load({...spot,latitude:30+i/10})))
  assert.ok(max<=4);assert.equal(calls,20)
})
test('recommendations route preserves the existing route guard',()=>{
  assert.deepEqual(journalRoute({page:'recommendations'}),{page:'recommendations'})
  assert.deepEqual(journalRoute({page:'private'}),{page:'journal'})
})
test('historical tides retain regional labels, stay private and never become future scoring inputs',()=>{
  const input=[session('one',{conditions:{...values,tide_cycle_label:'7물',tide_convention:'8',tide_events:[{type:'high',height_cm:400}]}}),session('other',{user_id:'other',conditions:{tide_cycle_label:'조금'}})]
  const before=JSON.stringify(input),rows=historicalTides(input,location,'u',now)
  assert.equal(rows.length,1);assert.equal(rows[0].label,'7물');assert.equal(rows[0].convention,'8');assert.equal(rows[0].eventCount,1)
  assert.equal(JSON.stringify(input),before)
  assert.equal(preferenceHistory([session('future',{ended_at:'2030-01-01T00:00:00Z'})],'u',now).length,0)
  const profile=preferenceProfile(preferenceHistory(sessions(),'u',now),location)
  assert.deepEqual(scoreForecast({...values,tide_cycle_label:'7물'},profile),scoreForecast(values,profile))
})
test('exact coverage threshold permits canonical wind plus wave metrics but never unknown wind',()=>{
  const profile=preferenceProfile(preferenceHistory(sessions(),'u',now),location)
  const result=scoreForecast({...values,wind_direction:null,swell_direction:null},profile)
  assert.equal(result.status,'recommended')
  const unknown=sessions().map(s=>({...s,conditions:{...values,wind_speed:10,manual_fields:['wave_height','wave_period']}}))
  const unknownProfile=preferenceProfile(preferenceHistory(unknown,'u',now),location)
  assert.equal(scoreForecast(values,unknownProfile).status,'moderate')
})
