import {SavedValue} from '../journal/SavedWaveTable.jsx'
import {usePreferences} from '../preferences/PreferencesContext.jsx'
import {fromKnots,formatWind} from '../lib/windUnits.js'
import {assessEnvironment,environmentReasons} from './environment.js'
import {forecastClock} from './time.js'
import {WaveTrend} from './WaveTrend.jsx'
import {preferenceLabels,preferredSlots} from './progressive.js'

export function assessedSlots(slots,hourly,location,coast) {
  return slots.map(row=>({...row,environment:assessEnvironment(row,{preceding:hourly,location,coast})}))
}

const details=[
  ['wind_gust_kn','돌풍'],['swell_height','주 너울 높이'],['swell_period','주 너울 주기'],['swell_direction','주 너울 방향'],
  ['wind_wave_height','풍파 높이'],['secondary_swell_height','두 번째 너울 높이'],['secondary_swell_period','두 번째 너울 주기'],
  ['secondary_swell_direction','두 번째 너울 방향'],['water_temperature','수온'],['air_temperature','기온'],
]
const waveUnits={swell_height:'m',swell_period:'s',wind_wave_height:'m',secondary_swell_height:'m',secondary_swell_period:'s'}
function ForecastValue({row,field,unit}) {
  const v=row[field]
  if(v==null)return <span title={{invalid:'유효하지 않은 예보 값',missing:'해당 시각에 값 없음'}[row.fieldStatus?.[field]] || '예보 항목 미제공'}>-</span>
  if(field.endsWith('_kn'))return formatWind(fromKnots(v),unit)
  if(waveUnits[field])return v+' '+waveUnits[field]
  return <SavedValue field={['secondary_swell_direction','wave_direction'].includes(field)?'swell_direction':field} value={v}/>
}

function SwellApproach({swell}) {
  if(!swell)return null
  const exposure={'unknown':'검증된 너울 노출 자료 없음','in-sector':'검증된 방향 범위에 해당','outside-sector':'검증된 방향 범위 밖'}
  return <>{[['주 너울',swell.primary],['두 번째 너울',swell.secondary]].map(([label,part])=>part&&
    <span key={label}> {label} 접근각 {Math.round(part.approach)}°: {exposure[part.exposure]}. </span>)}</>
}
const relativeLabels={onshore:'온쇼어',offshore:'오프쇼어',sideshore:'사이드쇼어'}
const geographicLimit={
  'far-from-coast':'선택한 위치와 해안선이 멀어 상대 풍향을 표시하지 않습니다.',
  'asset-unavailable':'해안선 자료를 불러오지 못해 상대 풍향을 표시하지 않습니다.',
  'no-coverage':'해안선 자료가 제공되지 않는 지역입니다.',
}
function geographicNote(environment){
  const {orientation,coverage,source}=environment
  if(orientation?.status==='verified')return '해변 방향 출처: '+source+'.'
  if(orientation?.status==='estimated')return '해안선에서 바다 방향 '+Math.round(orientation.seawardBearing)%360+'°를 추정했습니다. '+
    (coverage.directionalScoringEligible?'온쇼어의 영향만 제한적으로 반영합니다.':'추정 방향은 환경 점수에 반영하지 않습니다.')
  if(orientation?.status==='ambiguous')return '해안 방향을 안정적으로 추정할 수 없어 상대 풍향 평가를 제외했습니다.'
  return geographicLimit[orientation?.reason] || environmentReasons.orientation_unknown
}
export function ForecastConditions({rows,date,timezone,selected,onSelect,onAnalyze}) {
  const {unit}=usePreferences()
  if(!rows.length)return <p className="empty">선택한 날짜에 남아 있는 예보가 없습니다.</p>
  const reasons=[...new Set(rows.flatMap(row=>row.environment.codes))]
  const material=reasons.filter(code=>!['orientation_unknown','gust_unknown','wind_onshore','wind_offshore','wind_sideshore','wind_calm','wind_direction_unknown'].includes(code))
  const displayTime=row=>forecastClock(row,rows)
  const best=preferredSlots(rows)
  const selectedRow=rows.find(row=>row.sampled_at===selected)??rows[0]
  const detailFields=rows.some(row=>row.wave_direction!=null)?[['wave_direction','전체 파랑 방향'],...details]:details
  return <>
    <WaveTrend rows={rows} date={date} timezone={timezone} selected={selected} onSelect={onSelect}/>
    <table className="forecast-table">
      <caption className="sr-only">시간별 해상 파도와 바람 예보</caption>
      <thead><tr><th scope="col">현지 시각</th><th scope="col">파고 · 주기</th><th scope="col">풍속 · 풍향</th><th scope="col">환경 · 내 선호도</th></tr></thead>
      <tbody>{rows.map(row=><tr key={row.sampled_at}>
        <th scope="row">{onAnalyze?<button type="button" className="forecast-time" onClick={()=>onAnalyze(row.sampled_at)} aria-label={displayTime(row)+' 내 선호도 분석'} aria-controls="forecast-personal-analysis"><time dateTime={row.sampled_at}>{displayTime(row)}</time></button>:<time dateTime={row.sampled_at}>{displayTime(row)}</time>}</th>
        <td><ForecastValue row={row} field="wave_height" unit={unit}/><small><ForecastValue row={row} field="wave_period" unit={unit}/></small></td>
        <td><ForecastValue row={row} field="wind_speed_kn" unit={unit}/><small><ForecastValue row={row} field="wind_direction" unit={unit}/></small>
          {relativeLabels[row.environment.spot?.wind?.kind] && <small>{relativeLabels[row.environment.spot.wind.kind]}{row.environment.orientation?.status==='estimated'?' 추정':''}</small>}</td>
        <td><strong className={'forecast-grade '+row.environment.status}>환경 {row.environment.status==='insufficient'?'정보 부족':row.environment.label}</strong>
          <small className="forecast-preference">내 선호도 {preferenceLabels[row.personal?.preference??'insufficient']}</small></td>
      </tr>)}</tbody>
    </table>
    {best.length>0 && <p className="condition-note">환경 양호 · 내 선호도 높음: {best.map(displayTime).join(' · ')} (표시된 예보 시각 기준)</p>}
    <section className="forecast-assessment" aria-label="일반 환경 평가">
      <h3>일반 환경 평가</h3>
      <p>{material.length?'일부 시간대: '+material.slice(0,2).map(code=>environmentReasons[code]).join(' '):'선택한 날짜의 해상 파고·주기와 바람을 비교합니다.'}</p>
      <details><summary>시간별 평가 근거</summary>
        <p>{geographicNote(selectedRow.environment)} 너울 접근각은 실제 해변 노출을 뜻하지 않습니다. 너울 노출과 조석은 점수에 반영하지 않습니다.</p>
        <ul>{rows.map(row=><li key={row.sampled_at} aria-current={row===selectedRow?'time':undefined}><strong>{displayTime(row)} · {row.environment.label}</strong>{' '}{row.environment.codes.filter(code=>code!=='orientation_unknown').map(code=>environmentReasons[code]).join(' ')}<SwellApproach swell={row.environment.spot?.swell}/>{!row.environment.coverage.composition && ' 너울·풍파 구성 자료가 부족합니다.'}</li>)}</ul>
      </details>
    </section>
    <details className="forecast-extra"><summary>너울 · 풍파 · 기온 등 상세 예보</summary><ul className="forecast-extra-list">{rows.map(row=><li key={row.sampled_at}>
      <strong>{displayTime(row)}</strong><dl>{detailFields.map(([field,label])=><div key={field}><dt>{label}</dt><dd><ForecastValue row={row} field={field} unit={unit}/></dd></div>)}</dl>
    </li>)}</ul></details>
  </>
}
