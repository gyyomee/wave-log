import React, { useMemo, useState } from 'react'
import { createRoot } from 'react-dom/client'
import Recommendations from '../../src/recommendations/Recommendations.jsx'
import { PreferencesContext } from '../../src/preferences/PreferencesContext.jsx'
import { localParts } from '../../src/recommendations/time.js'
import { fromKnots } from '../../src/lib/windUnits.js'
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
  conditions:{wave_height:1,wave_period:9,wind_speed:10,wind_direction:0,swell_direction:0,manual_fields:['wave_height','wave_period','wind_speed','wind_direction','swell_direction']},
})))
function Fixture() {
  const [unit,setUnit]=useState('kts'),[fail,setFail]=useState(false),[loads,setLoads]=useState(0)
  const client=useMemo(()=>({load:async()=>{
    setLoads(n=>n+1)
    if(fail) throw new Error('테스트 예보 오류')
    const today=localParts(Date.now(),'Asia/Seoul').date,start=Date.parse(today+'T00:00:00+09:00')
    return {timezone:'Asia/Seoul',fetchedAt:new Date().toISOString(),errors:[],hourly:Array.from({length:168},(_,i)=>({
      sampled_at:new Date(start+i*3600000).toISOString(),wave_height:i%2===0?1:3,wave_period:i%2===0?9:3,
      wind_speed:fromKnots(10),wind_direction:0,swell_direction:0,water_temperature:null,air_temperature:16,
    }))}
  }}),[fail])
  return <div className="journal-shell"><header><h1>Wave Log · 테스트 데이터</h1><output aria-label="예보 조회 횟수">{loads}</output><label>테스트 단위<select value={unit} onChange={e=>setUnit(e.target.value)}><option value="kts">kts</option><option value="m/s">m/s</option></select></label><label><input type="checkbox" checked={fail} onChange={e=>setFail(e.target.checked)}/> 예보 오류 모의</label></header><main className="journal-content"><PreferencesContext.Provider value={{unit}}><Recommendations userId="fixture" sessions={sessions} spots={spots} client={client}/></PreferencesContext.Provider></main></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
