// Dev-only synthetic data. No Supabase client or external API is called.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import JournalHeader from '../../src/components/JournalHeader'
import Icon from '../../src/components/Icon'
import CalendarView from '../../src/journal/CalendarView'
import SessionRows from '../../src/journal/SessionRows'
import SessionDetail from '../../src/journal/SessionDetail'
import ConditionsEditor from '../../src/journal/ConditionsEditor'
import TimeInput from '../../src/journal/TimeInput'
import RatingInput from '../../src/journal/RatingInput'
import EquipmentInput from '../../src/equipment/EquipmentInput'
import EquipmentManager from '../../src/equipment/EquipmentManager'
import {EquipmentContext} from '../../src/equipment/EquipmentContext'
import MyPage from '../../src/preferences/MyPage'
import AccountDataManagement from '../../src/preferences/AccountDataManagement'
import WindUnitControl from '../../src/preferences/WindUnitControl'
import Statistics from '../../src/journal/Statistics'
import Recommendations from '../../src/recommendations/Recommendations'
import {PreferencesContext} from '../../src/preferences/PreferencesContext'
import {forecastRange,forecastState} from '../../src/journal/forecast'
import {useJournalScroll} from '../../src/journal/useJournalScroll'
import {shiftMonth} from '../../src/journal/dates'
import {localParts} from '../../src/lib/timezones'
import '../../src/styles.css'
import '../../src/journal/journal.css'

const start='2026-12-07T00:00:00Z',end='2026-12-07T06:00:00Z',ctx=JSON.stringify([36,126,start,end]),ranges=forecastRange(start,end)
const original=forecastState({context:ctx,wetsuit:'4/3mm 풀슈트',tide_cycle_label:'조금',tide_events:[{id:'t',type:'high',date:'2026-12-07',time:'10:30',height_cm:120,source:'manual',timezone:'Asia/Seoul',occurred_at:'2026-12-07T01:30:00Z'}],condition_hourly:[{fields:['wave_height','wave_period','swell_direction','wind_speed','wind_direction','water_temperature','air_temperature'],metadata:{context:ctx,wind_speed_unit:'m/s'},rows:ranges.map(r=>({sampled_at:r.forecast_at,wave_height:.8,wave_period:9,swell_direction:270,wind_speed:4,wind_direction:45,water_temperature:16,air_temperature:18}))}]},ranges,ctx)
const spots=[{id:'test',user_id:'fixture',name:'테스트 해변',region:'테스트 지역',country_code:'KR',timezone:'Asia/Seoul',latitude:36,longitude:126}]
const equipment=[{id:'board',equipment_type:'surfboard',name:'테스트 롱보드',is_active:true},{id:'suit',equipment_type:'wetsuit',name:'4/3mm 풀슈트',is_active:true}]
const client={load:async()=>{const day=localParts(Date.now(),'Asia/Seoul').date,base=Date.parse(day+'T00:00:00+09:00');return{timezone:'Asia/Seoul',fetchedAt:new Date().toISOString(),errors:[],hourly:Array.from({length:168},(_,i)=>({sampled_at:new Date(base+i*3600000).toISOString(),wave_height:.8,wave_period:9,wind_speed_kn:8,wind_direction:45,swell_direction:270,water_temperature:16,air_temperature:18}))}}}

function Fixture(){
 const [page,setPage]=useState('journal'),[date,setDate]=useState('2026-12-07'),[month,setMonth]=useState('2026-12'),[filter,setFilter]=useState(''),[view,setView]=useState('calendar')
 const [state,setState]=useState(original),[unit,setUnit]=useState('kts'),[board,setBoard]=useState('테스트 롱보드'),[time,setTime]=useState('09:00'),[rating,setRating]=useState(4),[notes,setNotes]=useState('검증용 일지입니다.\n실제 사용자 기록이 아니며 서버에 저장되지 않습니다.')
 const scroll=useJournalScroll(page)
 const session={id:'fixture',user_id:'fixture',spot_id:'test',spot:spots[0],session_timezone:'Asia/Seoul',started_at:start,ended_at:end,board_name:board,overall_rating:rating,wave_rating:4,crowd_level:2,notes,conditions:state}
 const sessions=[session]
 const onReturn=()=>{scroll.restore();setView('calendar');setPage('journal')}
 const open=()=>{scroll.remember(session.id);setPage('detail')}
 function move(delta){const next=shiftMonth(month,delta);setMonth(next);setDate(next+'-01')}
 return <PreferencesContext.Provider value={{unit,ready:true,change:setUnit}}><EquipmentContext.Provider value={{items:equipment,loading:false,error:'',register:async()=>[],rename:async()=>{},archive:async()=>{}}}>
 <div className="journal-shell"><JournalHeader/><nav className="journal-nav" aria-label="메인 메뉴">{[['journal','캘린더'],['recommendations','파도 예보'],['account','마이페이지']].map(([key,label])=><button key={key} aria-current={page===key?'page':undefined} onClick={()=>setPage(key)}>{label}</button>)}</nav>
 <main className="journal-content"><small>테스트용 가상 자료 · 저장되지 않음</small>
 {page==='detail'?<SessionDetail session={session} onEdit={()=>setPage('edit')} onDelete={()=>{}} onReturn={onReturn}/>:
 page==='account'?<MyPage nickname="테스트 서퍼" onStatistics={()=>setPage('statistics')} onEquipment={()=>setPage('equipment')} onSettings={()=>setPage('preferences')} onLogout={()=>{}}/>:
 page==='statistics'?<Statistics sessions={sessions} spots={spots}/>:
 page==='equipment'?<EquipmentManager/>:
 page==='recommendations'?<Recommendations sessions={sessions} spots={spots} userId="fixture" client={client}/>:
 page==='preferences'?<section><h2>환경설정</h2><WindUnitControl/><AccountDataManagement userId="fixture" exportData={async()=>({journal_summary:[]})} download={()=>{}} deleteAccount={async()=>{throw Error('테스트 환경에서 회원 탈퇴는 비활성화되어 있습니다.')}}/></section>:
 page==='edit'?<section><h2>기록 수정</h2><form className="journal-form" onSubmit={e=>{e.preventDefault();setPage('detail')}}><fieldset>
 <p className="session-date">{date}</p><label>시작 시간<TimeInput value={time} onChange={e=>setTime(e.target.value)}/></label>
 <EquipmentInput label="서핑보드" type="surfboard" items={equipment} value={board} onChange={setBoard}/>
 <EquipmentInput label="서핑 슈트" type="wetsuit" items={equipment} value={state.wetsuit || ''} onChange={value=>setState(old=>({...old,wetsuit:value}))}/>
 <RatingInput label="전체 만족도" value={rating} onChange={setRating}/>
 <ConditionsEditor data={{state,setState,ranges,start,end,timezone:'Asia/Seoul',ctx,retry(){}}}/>
 <label>메모<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows={5}/></label></fieldset><div className="actions"><button type="button" onClick={()=>setPage('detail')}>취소</button><button className="save">저장</button></div></form></section>:
 <section><div className="toolbar"><h2>서핑 기록</h2><div className="segments" aria-label="보기"><button aria-pressed={view==='calendar'} onClick={()=>setView('calendar')}>캘린더</button><button aria-pressed={view==='list'} onClick={()=>setView('list')}>목록</button></div></div>
 <label className="spot-filter">스팟<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="">전체 스팟</option><option value="test">테스트 해변</option></select></label>
 {view==='calendar'?<><div className="toolbar month-nav"><button aria-label="이전 달" onClick={()=>move(-1)}><Icon name="left"/></button><h3>{month.replace('-','년 ')}월</h3><button aria-label="다음 달" onClick={()=>move(1)}><Icon name="right"/></button></div>
 <CalendarView month={month} sessions={sessions} date={date} today="2026-12-07" onDateChange={setDate}/>
 <div className="toolbar day-toolbar"><h3>{date}</h3><button onClick={()=>setPage('edit')}><Icon name="plus"/>기록 추가</button></div></>:null}
 <SessionRows sessions={view==='list'||date==='2026-12-07'?sessions:[]} open={open} showConditions/></section>}
 </main></div></EquipmentContext.Provider></PreferencesContext.Provider>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
