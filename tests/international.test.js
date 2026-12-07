import test from 'node:test'
import assert from 'node:assert/strict'
import {localInstant,localParts,calendarDate,sessionTimezone,spotTimezone,sameTimezone,validTimezone} from '../src/lib/timezones.js'
import {sessionTimes} from '../src/journal/sessionTimes.js'
import {forecastRange,forecastState,forecastRequest} from '../src/journal/forecast.js'
import {serializeTides} from '../src/journal/tides.js'
import {savePlace} from '../src/journal/suggestions.js'
import {mapPoint} from '../src/journal/mapPoint.js'
import {requestFor,parseMarine} from '../src/services/marineApi.js'
import {fetchConditionSnapshot} from '../src/services/conditionApi.js'
import {preferenceHistory,preferenceProfile,historicalTides} from '../src/recommendations/model.js'

test('Korea, Philippines, Bali and Japan convert local clocks to UTC and retain local calendar dates',()=>{
  for(const [zone,expected] of [['Asia/Seoul','2026-11-28T15:30:00.000Z'],['Asia/Manila','2026-11-28T16:30:00.000Z'],['Asia/Makassar','2026-11-28T16:30:00.000Z'],['Asia/Tokyo','2026-11-28T15:30:00.000Z']]){
    const at=localInstant('2026-11-29','00:30',zone)
    assert.equal(at,expected)
    assert.deepEqual(localParts(at,zone),{date:'2026-11-29',time:'00:30'})
    assert.equal(calendarDate({started_at:at,session_timezone:zone}),'2026-11-29')
  }
  assert.equal(validTimezone('+08:00'),false)
  assert.equal(validTimezone('Not/AZone'),false)
  assert.equal(sameTimezone('Asia/Calcutta','Asia/Kolkata'),true)
})
test('legacy Korean dates/seconds are unchanged; unknown history cannot inherit a newly added spot timezone',()=>{
  const saved={started_at:'2026-01-01T15:01:12.345Z',ended_at:'2026-01-01T16:02:13.456Z',spot:{country:'KR'}}
  assert.equal(calendarDate(saved),'2026-01-02')
  const unchanged=sessionTimes('2026-01-02','00:01','01:02',saved,'Asia/Seoul')
  assert.equal(unchanged.started_at,saved.started_at);assert.equal(unchanged.ended_at,saved.ended_at)
  const unknown={...saved,spot:{country:'PH',timezone:'Asia/Manila'}}
  assert.equal(sessionTimezone(unknown),null);assert.equal(calendarDate(unknown),null)
  assert.match(sessionTimes('2026-01-02','00:01','01:02',unknown,'Asia/Manila').error,/확인/)
  assert.equal(spotTimezone({country:'US'}),null)
  assert.equal(sessionTimezone({...unknown,session_timezone:'Pacific/Honolulu'}),'Pacific/Honolulu')
})
test('DST gaps and overlaps reject new input; unchanged existing ambiguous instants are preserved',()=>{
  assert.throws(()=>localInstant('2026-03-08','02:30','America/New_York'),/서머타임/)
  assert.throws(()=>localInstant('2026-11-01','01:30','America/New_York'),/서머타임/)
  const saved={session_timezone:'America/New_York',started_at:'2026-11-01T05:30:12Z',ended_at:'2026-11-01T07:00:00Z'}
  assert.equal(sessionTimes('2026-11-01','01:30','02:00',saved,'America/New_York').started_at,saved.started_at)
  assert.equal(localInstant('2026-07-01','09:00','America/New_York'),'2026-07-01T13:00:00.000Z')
  assert.equal(localInstant('2026-01-01','09:00','America/New_York'),'2026-01-01T14:00:00.000Z')
})
test('international overnight sessions preserve dates and local three-hour 90-minute boundaries',()=>{
  for(const zone of ['Asia/Manila','Asia/Makassar','Asia/Tokyo','Pacific/Honolulu','Asia/Kathmandu','America/New_York']){
    const times=sessionTimes('2026-12-31','22:00','02:00',null,zone)
    assert.equal(times.endDate,'2027-01-01')
    assert.deepEqual(forecastRange(times.started_at,times.ended_at,zone).map(r=>localParts(r.forecast_at,zone)),[
      {date:'2026-12-31',time:'21:00'},{date:'2027-01-01',time:'00:00'},{date:'2027-01-01',time:'03:00'},
    ])
    const ranges=end=>forecastRange(localInstant('2026-11-29','08:00',zone),localInstant('2026-11-29',end,zone),zone).map(r=>localParts(r.forecast_at,zone).time)
    assert.deepEqual(ranges('13:30'),['06:00','09:00','12:00'])
    assert.deepEqual(ranges('13:31'),['06:00','09:00','12:00','15:00'])
  }
})
test('local forecast range skips nonexistent DST boundaries and preserves manual input on time changes',()=>{
  const zone='America/New_York',start=localInstant('2026-03-08','00:00',zone),end=localInstant('2026-03-08','05:00',zone)
  assert.deepEqual(forecastRange(start,end,zone).map(r=>localParts(r.forecast_at,zone).time),['00:00','03:00','06:00'])
  const manual={wave_height:2,manual_fields:['wave_height'],condition_intervals:[],condition_hourly:[]}
  const state=forecastState(manual,forecastRange(start,end,zone),null)
  const newer=forecastState(state,forecastRange(localInstant('2026-03-08','09:00',zone),localInstant('2026-03-08','12:00',zone),zone),null)
  assert.equal(newer.wave_height,2);assert.equal(newer._forecast.length,2)
  assert.equal(newer._forecast.some(r=>state._forecast.some(old=>old.id===r.id)),false)
})
test('map pin coordinates are explicit, validate ranges and preserve exact precision',()=>{
  assert.equal(mapPoint(null),null);assert.equal(mapPoint({latitude:'',longitude:0}),null)
  assert.equal(mapPoint({latitude:86,longitude:0}),null)
  assert.deepEqual(mapPoint({latitude:-8.1234567,longitude:115.2345678}),{latitude:-8.1234567,longitude:115.2345678})
  assert.deepEqual(mapPoint({latitude:0,longitude:0}),{latitude:0,longitude:0})
})
test('custom/Geoapify metadata persist and only identical name plus coordinates reuse a spot',async()=>{
  const place={name:' Test Beach ',latitude:-8.2,longitude:115.1,country:'ID',country_code:'ID',country_name:'Indonesia',timezone:'Asia/Makassar',region:'Bali',search_provider:'manual',external_place_id:null}
  let creates=0
  const create=async p=>{creates++;return {id:'new',...p}},update=async(id,p)=>({id,...p})
  const first=await savePlace([],null,place,create,update)
  assert.equal(first.spot.timezone,'Asia/Makassar');assert.equal(first.spot.country_code,'ID')
  const again=await savePlace([first.spot],null,place,create,update)
  assert.equal(again.spot.id,'new');assert.equal(creates,1)
  await savePlace([first.spot],null,{...place,name:'Different break'},create,update)
  assert.equal(creates,2)
  const enriched=await savePlace([{id:'old',name:'Old beach'}],'old',place,create,update)
  assert.equal(enriched.spot.id,'old');assert.equal(enriched.spot.latitude,-8.2)
})
test('tide events use spot-local days and unchanged historical UTC instants remain exact',()=>{
  const events=serializeTides([{type:'high',date:'2026-11-29',time:'00:30',height_cm:0}], 'Asia/Manila')
  assert.equal(events[0].occurred_at,'2026-11-28T16:30:00.000Z');assert.equal(events[0].height_cm,0)
  events[0].occurred_at='2026-11-28T16:30:12Z'
  assert.equal(serializeTides(events,'Asia/Manila')[0].occurred_at,events[0].occurred_at)
})
test('marine requests use local date boundaries, validate response timezone and keep fractional UTC samples',()=>{
  const zone='Asia/Kathmandu',session={id:'test',...sessionTimes('2026-11-29','00:00','03:00',null,zone)},spot={latitude:27,longitude:85,timezone:zone}
  const request=requestFor(session,spot,Date.parse('2026-11-29T00:00:00Z'))
  const url=new URL(request.url)
  assert.equal(url.searchParams.get('start_date'),'2026-11-29');assert.equal(url.searchParams.get('timezone'),zone)
  const body={timezone:zone,hourly:{time:[Date.parse(session.started_at)/1000],wave_height:[0]},hourly_units:{wave_height:'m'}}
  const rows=parseMarine(body,request,session)
  assert.equal(rows.length,1);assert.equal(rows[0].sampled_at,session.started_at);assert.equal(rows[0].wave_height,0)
  assert.throws(()=>parseMarine({...body,timezone:'Asia/Seoul'},request,session),/시간대/)
})
test('weather/marine local queries retain exact UTC alignment and reject mismatched timezone without fabricated data',async()=>{
  const zone='Asia/Manila',session=sessionTimes('2026-11-29','09:00','12:00',null,zone),spot={latitude:15.76,longitude:121.57,timezone:zone}
  const request=forecastRequest(session.started_at,session.ended_at,spot,zone),urls=[]
  const result=await fetchConditionSnapshot(request,spot,{now:Date.parse('2026-11-29T00:00:00Z'),fetcher:async value=>{
    const url=new URL(value);urls.push(url)
    return {ok:true,json:async()=>({timezone:'Asia/Seoul',hourly:{time:[Date.parse(request.started_at)/1000]},hourly_units:{wind_speed_10m:'kn'}})}
  }})
  assert.equal(urls.length,3);assert.ok(urls.every(url=>url.searchParams.get('timezone')===zone))
  assert.equal(result.hourly.length,0);assert.equal(result.errors.length,3)
})
test('international recommendation history retains manual wind and location-specific evidence without unknown history',()=>{
  const sessions=Array.from({length:5},(_,i)=>({id:String(i),user_id:'a',spot_id:'bali',session_timezone:'Asia/Makassar',started_at:'2026-11-01T00:00:00Z',ended_at:'2026-11-01T01:00:00Z',wave_rating:5,conditions:{wave_height:1,wave_period:9,wind_speed:8,manual_fields:['wave_height','wave_period','wind_speed']}}))
  const history=preferenceHistory([...sessions,{...sessions[0],id:'unknown',session_timezone:null,spot:{country:'ID'}}],'a',Date.parse('2026-11-29'))
  assert.equal(history.length,5)
  assert.equal(preferenceProfile(history,{spotIds:['bali']}).mode,'local')
  assert.equal(preferenceProfile(history,{spotIds:['other']}).mode,'insufficient')
  assert.equal(historicalTides([{...sessions[0],conditions:{tide_cycle_label:'custom'}}],{spotIds:['bali']},'a')[0].timezone,'Asia/Makassar')
})

test('legacy Korean evidence must be present and non-conflicting, matching the database trigger',()=>{
  for(const spot of [{country:' kr '},{country:'대한민국',country_code:'KR'},{country:'',country_code:'KR'}])
    assert.equal(sessionTimezone({spot}),'Asia/Seoul')
  for(const spot of [{name:'만리포',latitude:36,longitude:126},{country:'Korea'},{country:'PH',country_code:'KR'},{country:'KR',country_code:'PH'},{country:'KR',timezone:'Asia/Manila'},{timezone:'Asia/Seoul'}])
    assert.equal(sessionTimezone({spot}),null)
  const legacy={spot:{country:'KR'},started_at:'2026-11-28T15:00:12.345Z',ended_at:'2026-11-28T17:00:13.456Z'}
  const edited=sessionTimes('2026-11-29','00:30','02:00',legacy,'Asia/Seoul')
  assert.equal(edited.error,'');assert.equal(edited.started_at,'2026-11-28T15:30:00.000Z')
  assert.equal(edited.ended_at,legacy.ended_at)
})
