import React, { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Recommendations from '../../src/recommendations/Recommendations.jsx'
import WaveRangeControl from '../../src/preferences/WaveRangeControl.jsx'
import { PreferencesContext } from '../../src/preferences/PreferencesContext.jsx'
import { localParts } from '../../src/recommendations/time.js'
import '../../src/styles.css'
import '../../src/journal/journal.css'

const spots=[
  {id:'a',user_id:'fixture',name:'테스트 해변 A',region:'테스트 지역',latitude:37,longitude:126},
  {id:'b',user_id:'fixture',name:'테스트 해변 B',region:'다른 테스트 지역',latitude:38,longitude:128},
  {id:'missing',user_id:'fixture',name:'위치 없는 테스트 스팟',latitude:null,longitude:null},
]
const sessions=spots.flatMap(spot=>Array.from({length:spot.id==='a'?5:1},(_,i)=>({
  session_timezone:'Asia/Seoul',id:spot.id+i,user_id:'fixture',spot_id:spot.id,spot,board_name:'테스트 보드',wave_rating:4,
  started_at:'2026-10-01T00:00:00Z',ended_at:'2026-10-01T02:00:00Z',
  conditions:{rating_intent:{wave_rating:'modified'},wave_height:1,wave_period:9,wind_speed:10,wind_direction:0,swell_direction:0,manual_fields:['wave_height','wave_period','wind_speed','wind_direction','swell_direction']},
})))
const rangeApi={
  load:async()=>{
    if(new URLSearchParams(location.search).has('missingWaveRange'))throw Object.assign(Error(),{code:'42703'})
    return JSON.parse(sessionStorage.getItem('wave-log-range-fixture')||'null')
  },
  save:async(_,range)=>{
    const row={preferred_wave_min_m:range.min,preferred_wave_max_m:range.max}
    sessionStorage.setItem('wave-log-range-fixture',JSON.stringify(row))
    return row
  },
}
const search=async(query,provider)=>[{
  id:provider,external:true,name:provider==='kakao'?'검색한 국내 해변':query.includes('사방')?'사방 해변':'검색한 해외 해변',region:query,
  latitude:provider==='kakao'?38.12345:query.includes('사방')?15.762022:21.27123,
  longitude:provider==='kakao'?128.12345:query.includes('사방')?121.568156:-157.82654,
  timezone:provider==='kakao'?'Asia/Seoul':query.includes('사방')?'Asia/Manila':'Pacific/Honolulu',search_provider:provider,
}]
function Fixture() {
  const [unit,setUnit]=useState('kts'),[fail,setFail]=useState(false),[loads,setLoads]=useState(0),[saved,setSaved]=useState(false),[settings,setSettings]=useState(false),[historyError,setHistoryError]=useState(false),[opened,setOpened]=useState('')
  const client=useMemo(()=>{
    const load=async spot=>{
    setLoads(n=>n+1)
    if(fail) throw new Error('테스트 예보 오류')
    const timezone=spot.timezone||'Asia/Seoul',today=localParts(Date.now(),timezone).date,start=Date.parse(today+'T00:00:00'+(timezone==='Asia/Seoul'?'+09:00':timezone==='Asia/Manila'?'+08:00':'-10:00'))
    return {timezone,fetchedAt:new Date().toISOString(),errors:[],hourly:Array.from({length:168},(_,i)=>({
      sampled_at:new Date(start+i*3600000).toISOString(),wave_height:i%2===0?1:3,wave_period:i%2===0?9:3,
      wind_speed_kn:10,wind_gust_kn:15,wind_direction:i%3===0?60:i%3===1?240:0,swell_height:1,swell_period:9,swell_direction:0,wind_wave_height:.4,water_temperature:null,air_temperature:16,
    }))}
    }
    return {load,loadTransient:load}
  },[fail])
  return <div className="journal-shell"><header><h1>Wave Log · 테스트 데이터</h1><output aria-label="예보 조회 횟수">{loads}</output><label>테스트 단위<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="kts">kts</option><option value="m/s">m/s</option></select></label><label><input type="checkbox" checked={fail} onChange={e=>setFail(e.target.checked)}/> 예보 오류 모의</label><label><input type="checkbox" checked={saved} onChange={e=>setSaved(e.target.checked)}/> 저장된 기록 모의</label><label><input type="checkbox" checked={historyError} onChange={e=>setHistoryError(e.target.checked)}/> 개인 기록 오류 모의</label><button onClick={()=>setSettings(v=>!v)}>{settings?'예보 화면':'선호 파고 설정'}</button><output aria-label="선택한 일지">{opened}</output></header><main className="journal-content"><PreferencesContext.Provider value={{unit}}>{settings?<WaveRangeControl userId="fixture" api={rangeApi}/>:<Recommendations userId="fixture" sessions={saved?sessions:[]} spots={saved?spots:[]} client={client} search={search} rangeApi={rangeApi} error={historyError?'모의 오류':''} onOpenSession={setOpened}/>}</PreferencesContext.Provider></main></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
