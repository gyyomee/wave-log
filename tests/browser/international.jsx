// Dev-only fixture: no authentication, persistence or private data requests.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import SpotInput from '../../src/journal/SpotInput'
import TimeInput from '../../src/journal/TimeInput'
import ConditionsEditor from '../../src/journal/ConditionsEditor'
import {sessionTimes} from '../../src/journal/sessionTimes'
import {forecastRange,forecastState} from '../../src/journal/forecast'
import {localParts} from '../../src/lib/timezones'
import '../../src/styles.css'
import '../../src/journal/journal.css'
const saved={id:'own',name:'Sabang Beach (saved)',region:'Baler',country_code:'PH',country_name:'Philippines',timezone:'Asia/Manila',latitude:15.76,longitude:121.57}
const external={id:'geoapify:fixture',name:'Sabang Beach',region:'Baler, Aurora',country_code:'PH',country_name:'Philippines',timezone:'Asia/Manila',latitude:15.76,longitude:121.57,external:true,search_provider:'geoapify'}
const search=async(query,provider)=>{
  if(query.toLowerCase().includes('error'))throw new Error('해외 검색 설정이 필요합니다. 국내 검색은 계속 사용할 수 있습니다.')
  if(provider==='geoapify')return query.toLowerCase().includes('sabang')?[external]:[]
  return [{...external,id:'kakao:fixture',name:'만리포해수욕장',country_code:'KR',country_name:'대한민국',region:'충남',timezone:'Asia/Seoul',search_provider:'kakao',latitude:36.78,longitude:126.14}]
}
const resolveMapLocation=async(point,name)=>({...point,name,timezone:'Asia/Manila',country_name:'Philippines',search_provider:'manual',external:true,id:'manual:fixture'})
function Fixture(){
  const [name,setName]=useState(''),[spot,setSpot]=useState(null),[start,setStart]=useState('22:00'),[end,setEnd]=useState('02:00'),[conditions,setConditions]=useState({})
  const zone=spot?.timezone || 'Asia/Seoul',times=sessionTimes('2026-11-29',start,end,null,zone),ranges=forecastRange(times.started_at,times.ended_at,zone)
  const data={state:forecastState(conditions,ranges,null),setState:setConditions,ranges,timezone:zone,start:times.started_at,end:times.ended_at,ctx:null,retry(){}}
  return <main className="journal-shell"><h1>Wave Log</h1><p>국제 스팟 검증용 · 저장되지 않는 가상 기록</p><section className="journal-content"><form className="journal-form" onSubmit={e=>e.preventDefault()}><fieldset>
    <SpotInput spots={[saved]} value={name} onChange={v=>{setName(v);setSpot(null)}} onSelect={s=>{setName(s.name);setSpot(s)}} selectedSpot={spot} search={search} resolveMapLocation={resolveMapLocation}/>
    {spot && <output aria-label="선택한 위치">{spot.name} · {spot.country_name} · {spot.timezone} · {spot.search_provider || '저장된 스팟'}</output>}
    <p>2026-11-29 · {zone}</p>
    <div className="form-grid"><label>시작 시간<TimeInput name="start" value={start} onChange={e=>setStart(e.target.value)}/></label><label>종료 시간<TimeInput name="end" value={end} onChange={e=>setEnd(e.target.value)}/></label></div>
    {times.error?<p role="alert">{times.error}</p>:<output aria-label="예보 시각">{ranges.map(r=>{const p=localParts(r.forecast_at,zone);return p.date+' '+p.time}).join(' / ')}</output>}
    <ConditionsEditor data={data}/>
  </fieldset></form></section></main>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
