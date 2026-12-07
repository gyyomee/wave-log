import { useEffect, useMemo, useState } from 'react'
import { journalLocations } from './locations.js'
import { preferenceHistory, preferenceProfile, scoreForecast, rankRecommendations, historicalTides } from './model.js'
import { forecastDays, localParts, upcomingSlots } from './time.js'
import { SavedValue } from '../journal/SavedWaveTable.jsx'
import { boardNames } from '../journal/suggestions.js'
import { tideConventions } from '../journal/tides.js'
import './recommendations.css'

export function RecommendationResults({rows}) {
  if(!rows.length) return <p className="empty">선택한 날짜에 남아 있는 예보가 없습니다.</p>
  return <ul className="recommendation-list">{rows.map(row=><li key={row.location.key+row.sampled_at}>
    <div className="recommendation-heading"><div><h3>{row.location.name}</h3><p>{row.location.region || ''}</p><time dateTime={row.sampled_at}>{row.date} {row.time}</time><small>{row.timezone}</small></div><strong className={'recommendation-label '+row.result.status}>{row.result.label}</strong></div>
    <dl className="forecast-values">{[['wave_height','파고'],['wave_period','주기'],['wind_speed','풍속'],['wind_direction','풍향'],['swell_direction','스웰 방향'],['water_temperature','수온'],['air_temperature','기온']].map(([key,label])=><div key={key}><dt>{label}</dt><dd><SavedValue field={key} value={row[key]}/></dd></div>)}</dl>
    <p className="recommendation-reasons">{row.result.reasons.join(' ')}</p>
    <small>{row.result.mode==='general' ? '다른 스팟 포함 참고 기록' : '비교에 사용한 기록'} {row.result.support}회</small>
  </li>)}</ul>
}
export default function Recommendations({sessions,spots,userId,client,loading=false,error=''}) {
  const locations=useMemo(()=>journalLocations(sessions,spots,userId),[sessions,spots,userId])
  const history=useMemo(()=>preferenceHistory(sessions,userId),[sessions,userId])
  const boards=useMemo(()=>boardNames(sessions.filter(s=>s.user_id===userId)),[sessions,userId])
  const [selection,setSelection]=useState(''),[day,setDay]=useState(0),[board,setBoard]=useState(''),[sort,setSort]=useState('time')
  const [now,setNow]=useState(Date.now),[refresh,setRefresh]=useState(0),[states,setStates]=useState({})
  const chosen=selection==='all' ? 'all' : locations.find(l=>l.key===selection)?.key || locations.find(l=>l.available)?.key || locations[0]?.key || ''
  const targets=useMemo(()=>locations.filter(l=>chosen==='all' || l.key===chosen),[locations,chosen])
  const minute=Math.floor(now/60000)
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),30000);return()=>clearInterval(timer)},[])
  useEffect(()=>{
    if(loading || error || !client) return
    let active=true
    for(const spot of targets.filter(l=>l.available)) {
      setStates(old=>({...old,[spot.key]:{...old[spot.key],loading:true,error:''}}))
      client.load(spot).then(data=>{if(active)setStates(old=>({...old,[spot.key]:{data,loading:false,error:''}}))},e=>{if(active)setStates(old=>({...old,[spot.key]:{loading:false,error:e.message}}))})
    }
    return()=>{active=false}
  },[targets,client,loading,error,minute,refresh])
  async function reload() {
    if(!client)return
    setNow(Date.now())
    // The client deduplicates these forced calls with the effect and limits refresh rate.
    for(const spot of targets.filter(l=>l.available)) client.load(spot,{force:true}).catch(()=>{})
    setRefresh(n=>n+1)
  }
  const rows=[]
  for(const location of targets) {
    const data=states[location.key]?.data
    if(!data) continue
    const date=forecastDays(now,data.timezone)[day],profile=preferenceProfile(history,location,board)
    for(const slot of upcomingSlots(data.hourly,data.timezone,now).filter(r=>r.date===date)) rows.push({...slot,location,timezone:data.timezone,result:scoreForecast(slot,profile)})
  }
  const ordered=rankRecommendations(rows,sort),singleData=targets.length===1 ? states[targets[0].key]?.data : null
  const days=singleData ? forecastDays(now,singleData.timezone) : null
  const pending=targets.some(l=>states[l.key]?.loading)
  return <section className="recommendations"><div className="toolbar"><h2>파도 추천</h2><button type="button" className="forecast-refresh" title="예보 새로고침" aria-label="예보 새로고침" disabled={!client || loading || pending || !targets.some(l=>l.available)} onClick={reload}>↻</button></div>
    {loading ? <p role="status">서핑 기록 불러오는 중...</p> : error ? <p role="alert">기록을 모두 불러온 뒤 추천을 확인할 수 있습니다.</p> : !locations.length ? <p className="empty">서핑 일지를 남긴 스팟이 없습니다.</p> : <>
      <div className="recommendation-filters"><label>스팟<select value={chosen} onChange={e=>setSelection(e.target.value)}><option value="all">전체 스팟</option>{locations.map(l=><option key={l.key} value={l.key}>{l.name}{l.region ? ' · '+l.region : ''}{!l.available ? ' · 위치 없음' : ''}</option>)}</select></label>
        <label>날짜<select value={day} onChange={e=>setDay(Number(e.target.value))}>{Array.from({length:7},(_,i)=><option key={i} value={i}>{days ? days[i]+(i===0 ? ' · 오늘' : '') : (i===0 ? '오늘' : i===1 ? '내일' : i+'일 후')+' · 스팟 현지 날짜'}</option>)}</select></label>
        <label>서핑보드<select value={board} onChange={e=>setBoard(e.target.value)}><option value="">전체 보드 기록</option>{boards.map(name=><option key={name} value={name}>{name}</option>)}</select></label>
        <label>정렬<select value={sort} onChange={e=>setSort(e.target.value)}><option value="time">시간순</option><option value="recommended">추천순</option></select></label></div>
      {targets.map(location=>{
        const state=states[location.key],data=state?.data
        const tides=historicalTides(sessions,location,userId,now)
        return <div className="forecast-status" key={location.key}>
          {!location.available ? <p>{location.name}: 저장된 위치가 없어 예보를 불러올 수 없습니다. 일지의 스팟 검색에서 위치를 선택해 주세요.</p> : state?.error ? <p role="alert">{location.name}: {state.error}</p> : <>
            {state?.loading && !data && <p role="status">{location.name} 예보 불러오는 중...</p>}
            {data && <><small>{location.name} · 갱신 {localParts(data.fetchedAt,data.timezone).date} {localParts(data.fetchedAt,data.timezone).time} ({data.timezone})</small>{data.errors.map(message=><p key={message} role="status">{message}</p>)}</>}
          </>}
          {tides.length>0 && <details><summary>과거 물때 기록 {tides.length}회</summary><ul>{tides.slice(0,3).map(tide=><li key={tide.id}>{localParts(tide.started_at,tide.timezone || 'UTC').date}: {!tide.timezone && 'UTC · 시간대 미확인 · '}{tide.label || '물때 미입력'}{tide.convention && ' · '+(tideConventions[tide.convention] || tide.convention)}{tide.eventCount>0 && ' · 만·간조 기록 '+tide.eventCount+'건'}</li>)}</ul><p>과거 기록이며 미래 조석 예보나 추천 점수로 사용하지 않습니다.</p></details>}
        </div>
      })}
      {ordered.length || !pending && targets.some(l=>states[l.key]?.data) ? <RecommendationResults rows={ordered}/> : null}
      <p className="condition-note">조석·물때 영향은 추천에 반영하지 않았습니다. 현지 조석과 안전 정보를 별도로 확인하세요.</p>
      <p className="condition-note">예측값은 실제 현장과 다를 수 있습니다. 추천은 과거 조건과의 유사성으로, 안전 판단이나 서핑 성공 확률이 아닙니다.</p>
    </>}
    <p className="forecast-attribution">예보 제공: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></p>
  </section>
}
