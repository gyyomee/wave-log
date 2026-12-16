import {useEffect,useMemo,useRef,useState} from 'react'
import ForecastDates from './ForecastDates'
import {journalLocations} from './locations.js'
import {forecastDays,localParts,upcomingSlots} from './time.js'
import SpotInput from '../journal/SpotInput'
import {transientLocation,forecastPin} from './forecastLocation.js'
import {assessedSlots,ForecastConditions} from './ForecastConditions'
import PersonalForecast from './PersonalForecast'
import {personalSamples,personalAssessment} from './progressive.js'
import {coastClient,observeCoast} from './coastData.js'
import {verifiedSpot} from './spotEnvironment.js'
import './recommendations.css'

export default function Recommendations({sessions,spots,userId,client,loading=false,error='',search,onOpenSession,rangeApi,geo=coastClient,offline=false}) {
  const locations=useMemo(()=>journalLocations(sessions,spots,userId),[sessions,spots,userId])
  const [selected,setSelected]=useState(null),[query,setQuery]=useState(''),[day,setDay]=useState(0)
  const [refresh,setRefresh]=useState(0),[state,setState]=useState(null)
  const [chosenTime,setChosenTime]=useState(null)
  const [board,setBoard]=useState(''),[analysisOpen,setAnalysisOpen]=useState(false)
  const [geography,setGeography]=useState(null)
  const handledRefresh=useRef(0)
  const target=selected?.transient || locations.find(l=>l.key===selected?.saved) || (!selected?locations.find(l=>l.available):null)
  useEffect(()=>{
    const force=refresh!==handledRefresh.current
    handledRefresh.current=refresh
    if(!client || !target?.available || !userId)return
    let current=true
    setState(previous=>({target,loading:true,data:previous?.target===target?previous.data:null}))
    const load=target.user_id===userId?client.load(target,{force}):client.loadTransient(target,{force})
    load.then(data=>{if(current)setState({target,data,loading:false})},
      error=>{if(current)setState(previous=>({target,data:previous?.data,error:error.message,loading:false}))})
    return()=>{current=false}
  },[client,target,refresh,userId,offline])
  useEffect(()=>{
    if(offline || !target?.available || verifiedSpot(target))return
    return observeCoast(geo,target,result=>setGeography({target,result}))
  },[geo,target,offline])
  function choose(spot) {
    setSelected({transient:transientLocation(spot)})
    setQuery(spot.name);setDay(0)
  }
  const current=state?.target===target?state:null,data=current?.data
  const now=data?.cachedOffline?Date.parse(data.fetchedAt):Date.now()
  const minute=Math.floor(now/60000)*60000
  const days=data?forecastDays(now,data.timezone):null
  const date=days?.[day]
  const coast=geography?.target===target?geography?.result:undefined
  const baseRows=useMemo(()=>data?assessedSlots(upcomingSlots(data.hourly,data.timezone,minute).filter(row=>row.date===date),data.hourly,target,coast):[],[data,minute,date,target,coast])
  const analysis=useMemo(()=>{
    if(!data || data.cachedOffline || loading || error)return null
    try {
      const history=personalSamples(sessions,userId,minute)
      return {history,rows:baseRows.map(row=>({...row,personal:personalAssessment(row,target,history.samples,{now:minute,board,historyCounts:history.counts})}))}
    }catch{return null}
  },[data,loading,error,sessions,userId,minute,baseRows,target,board])
  const rows=analysis?.rows??baseRows
  const selectedTime=rows.some(row=>row.sampled_at===chosenTime) ? chosenTime : (rows.find(row=>row.wave_height!=null) || rows[0])?.sampled_at
  const updated=data?localParts(data.fetchedAt,data.timezone):null
  return <section className="recommendations">
    <div className="toolbar"><h2>파도 예보</h2><button type="button" className="forecast-refresh" title="예보 새로고침" aria-label="예보 새로고침" disabled={!client || !target?.available || !current || current.loading} onClick={()=>setRefresh(i=>i+1)}>↻</button></div>
    <div className="forecast-location">
      <SpotInput spots={[]} value={query} onChange={setQuery} onSelect={choose} search={search} resolveMapLocation={forecastPin} selectedSpot={target} locationValid={!!target} offline={offline}/>
      {locations.length>0 && <label className="forecast-saved">기록한 스팟<select value={target?.user_id===userId?target.key:''} onChange={e=>{setSelected({saved:e.target.value});setQuery('');setDay(0)}}>
        <option value="">검색 또는 지도 위치</option>{locations.map(spot=><option key={spot.key} value={spot.key}>{spot.label}{!spot.available?' · 위치 없음':''}</option>)}
      </select></label>}
    </div>
    {!target && <p className="empty">장소를 검색하거나 지도에서 위치를 선택해 예보를 확인하세요.</p>}
    {target && <div className="forecast-status">
      <h3>{target.name}</h3>{target.region && <p>{target.region}</p>}
      {!target.available?<p>저장된 위치가 없습니다. 검색이나 지도에서 위치를 선택해 주세요.</p>:!current || current.loading?<p role="status">예보 불러오는 중...</p>:null}
      {current?.error && <p role="alert">{current.error}{data && ' 이전 조회 결과를 표시합니다.'}</p>}
      {data && <>{data.cachedOffline&&<p role="status">오프라인 · 저장된 예보입니다. 현재 예보나 추천이 아닙니다.</p>}<small>마지막 예보 업데이트: {updated.date} {updated.time} · {data.timezone}</small>{data.errors.map(message=><p key={message} role="status">{message}</p>)}</>}
    </div>}
    {data && <>
      <ForecastDates days={days} day={day} onChange={setDay} archived={data.cachedOffline}/>
      <ForecastConditions rows={rows} date={date} timezone={data.timezone} selected={selectedTime} onSelect={setChosenTime} onAnalyze={time=>{setChosenTime(time);setAnalysisOpen(true);document.getElementById('forecast-personal-summary')?.focus()}}/>
      {!data.cachedOffline&&<PersonalForecast key={target.key} rows={rows} selected={selectedTime} onSelect={setChosenTime} location={target} sessions={sessions} userId={userId} now={now} loading={loading} error={error || (!loading && !analysis)} history={analysis?.history} board={board} onBoard={setBoard}
        open={analysisOpen} onToggle={setAnalysisOpen} onOpenSession={onOpenSession} rangeApi={rangeApi}/>}
    </>}
    <p className="condition-note">예보는 선택한 위치의 인근 모델 격자 값이며 실제 쇄파 높이나 안전을 보장하지 않습니다. 조석·현장 정보와 입수 가능 여부는 별도로 확인하세요.</p>
    <p className="forecast-attribution">예보 제공: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a> · 국내 검색: <a href="https://map.kakao.com/" target="_blank" rel="noreferrer">카카오맵</a></p>
    {data && coast?.source && <p className="forecast-attribution">해안선 데이터: © <a href={coast.source.url} target="_blank" rel="noreferrer">{coast.source.name}</a> · <a href={import.meta.env.BASE_URL+'coastline/LICENSE.md'}>ODbL 1.0</a></p>}
  </section>
}
