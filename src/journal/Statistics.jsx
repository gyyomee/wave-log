import { useMemo, useState } from 'react'
import { journalStatistics } from './statisticsModel'
import { calendarDate } from '../lib/timezones'

import StatisticsSummary from './StatisticsSummary'

const format=value=>value==null ? '-' : new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(value)
export default function Statistics({sessions,spots,loading,error}) {
  const [from,setFrom]=useState(''),[to,setTo]=useState(''),[spotId,setSpotId]=useState('')
  const data=useMemo(()=>journalStatistics(sessions,{from,to,spotId}),[sessions,from,to,spotId])
  return <section><h2>서핑 통계</h2>
    {sessions.some(s=>!calendarDate(s)) && <p role="status">현지 날짜를 확인할 수 없는 기록은 통계에서 제외했습니다. 원본 기록은 유지됩니다.</p>}
    <div className="statistics-filters"><label>시작일<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label><label>종료일<input type="date" value={to} min={from || undefined} onChange={e=>setTo(e.target.value)}/></label><label>스팟<select value={spotId} onChange={e=>setSpotId(e.target.value)}><option value="">전체 스팟</option>{spots.map(spot=><option value={spot.id} key={spot.id}>{spot.name}</option>)}</select></label></div>
    {loading ? <p role="status">통계 불러오는 중...</p> : error ? <p role="alert">기록을 모두 불러온 뒤 통계를 확인할 수 있습니다.</p> : from && to && from>to ? <p role="alert">종료일은 시작일 이후여야 합니다.</p> : !data.count ? <p className="empty">선택한 기간에 서핑 기록이 없습니다.</p> : <>
      <dl className="statistics-summary">{[['기록 수',data.count+'회'],['서핑한 날',data.days+'일'],['서핑 시간',format(data.hours)+'h'],['평균 만족도',format(data.overall)],['평균 파도 평점',format(data.wave)],['평균 혼잡도',format(data.crowd)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      <StatisticsSummary title="월별" rows={data.months}/><StatisticsSummary title="스팟별" rows={data.spots}/><StatisticsSummary title="서핑보드별" rows={data.boards}/>
    </>}
  </section>
}
