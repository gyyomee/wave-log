// All journal values are synthetic and all callbacks are memory-only.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import CalendarView from '../../src/journal/CalendarView'
import ConditionsEditor from '../../src/journal/ConditionsEditor'
import ConditionsDetail from '../../src/journal/ConditionsDetail'
import Statistics from '../../src/journal/Statistics'
import TimeInput from '../../src/journal/TimeInput'
import RatingInput from '../../src/journal/RatingInput'
import {forecastRange,forecastState} from '../../src/journal/forecast'
import {PreferencesContext} from '../../src/preferences/PreferencesContext'
import '../../src/styles.css'
import '../../src/journal/journal.css'
const start='2026-12-03T00:00:00Z',end='2026-12-03T06:00:00Z',ctx=JSON.stringify([36,126,start,end]),ranges=forecastRange(start,end)
const initial=forecastState({context:ctx,condition_hourly:[{fields:['wave_height','wave_period','wind_speed'],metadata:{context:ctx,wind_speed_unit:'m/s'},rows:ranges.map(r=>({sampled_at:r.forecast_at,wave_height:1,wave_period:8,wind_speed:4}))}]},ranges,ctx)
const spot={id:'fixture',name:'모바일에서 확인하는 아주 긴 서핑 스팟 이름 Test Beach Long Name',country_code:'KR',timezone:'Asia/Seoul'}
function Fixture(){
 const [view,setView]=useState('calendar'),[date,setDate]=useState('2026-12-03'),[state,setState]=useState(initial),[time,setTime]=useState('09:00'),[rating,setRating]=useState(3),[unit,setUnit]=useState('kts')
 const session={id:'fixture',user_id:'fixture',spot_id:spot.id,spot,session_timezone:'Asia/Seoul',started_at:start,ended_at:end,wave_rating:4,overall_rating:3,crowd_level:3,conditions:state}
 return <PreferencesContext.Provider value={{unit,ready:true,change:setUnit}}>
 <div className="journal-shell"><header className="journal-header"><h1>Wave Log</h1><span>가상 자료 검증 · 저장되지 않음</span></header><nav className="journal-nav"><button onClick={()=>setView('calendar')}>캘린더</button><button onClick={()=>setView('editor')}>입력 검증</button><button onClick={()=>setView('statistics')}>통계 검증</button></nav>
 <main className="journal-content">{view==='calendar'?<><CalendarView month="2026-12" sessions={[session]} date={date} today="2026-12-03" onDateChange={setDate}/><p>{date}</p><button onClick={()=>setView('detail')}>{spot.name}</button></>:view==='detail'?<><h2>{spot.name}</h2><ConditionsDetail session={session}/></>:view==='statistics'?<Statistics sessions={[session]} spots={[spot]}/>:<form className="journal-form" onSubmit={e=>e.preventDefault()}><fieldset><label>시작 시간<TimeInput value={time} onChange={e=>setTime(e.target.value)}/></label><RatingInput label="만족도" value={rating} onChange={setRating}/><ConditionsEditor data={{state,setState,ranges,start,end,timezone:'Asia/Seoul',ctx,retry(){}}}/></fieldset></form>}</main></div>
 </PreferencesContext.Provider>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
