import ScreenBoundary from '../components/ScreenBoundary'
import {historicalTides} from './model.js'
import {forecastClock,localParts} from './time.js'
import {preferenceLabels,preferenceReasons,preferenceConflict} from './progressive.js'
import {compareWaveRange} from '../preferences/waveRange.js'
import {useWaveRange} from '../preferences/WaveRangeControl.jsx'
import {boardNames} from '../journal/suggestions.js'
import {tideConventions} from '../journal/tides.js'
import {usePreferences} from '../preferences/PreferencesContext.jsx'
import {formatWind,fromKnots} from '../lib/windUnits.js'
import {formatSaved} from '../journal/savedConditions.js'

const explicitLabel={inside:'설정한 선호 파고 범위에 해당',outside:'설정한 선호 파고 범위를 벗어남',unknown:'선호 파고와 비교할 예보 값 없음'}
function ComparisonValues({values,unit}) {
  return <dl className="forecast-comparison-values">
    <div><dt>파고</dt><dd>{formatSaved(values.wave_height,' m')}</dd></div>
    <div><dt>주기</dt><dd>{formatSaved(values.wave_period,' s')}</dd></div>
    <div><dt>풍속</dt><dd>{formatWind(values.wind_speed,unit)}</dd></div>
  </dl>
}
export function HistoricalMatches({result,row,rows,onOpenSession}) {
  const {unit}=usePreferences()
  const {total,sameSpot,crossSpot}=result.matchCounts
  const comparedWind=result.matches.some(match=>match.windCompared)
  const missingWind=result.matches.some(match=>!match.windCompared)
  return <>
    <p className="forecast-match-count">조건이 비슷한 기록 {total}개: 같은 스팟 {sameSpot}개 · 다른 스팟 {crossSpot}개</p>
    {result.matches.length>0 && <details><summary>{total>result.matches.length?'유사 기록 '+total+'개 중 '+result.matches.length+'개 표시':'유사한 과거 기록 '+total+'개'}</summary>
      <p className="condition-note">파고·주기가 비슷한 기록입니다.{comparedWind && ' 예보와 기록 양쪽에 풍속이 있으면 함께 비교합니다.'}{missingWind && ' 값이 없거나 단위를 확인할 수 없는 풍속은 비교에서 제외했습니다.'}</p>
      <div className="forecast-comparison-current"><strong>선택한 예보 · <time dateTime={row.sampled_at}>{forecastClock(row,rows)}</time></strong>
        <ComparisonValues values={{...row,wind_speed:fromKnots(row.wind_speed_kn)}} unit={unit}/>
      </div>
      <ul className="forecast-personal-results">{result.matches.map(({sample,local,windCompared})=><li key={sample.id}>
        <div className="forecast-comparison-row">
          <div><strong>{sample.date} · {sample.spotName||'서핑 스팟'}</strong><small>{local?'같은 스팟':'다른 스팟'} · 파도 평점 {sample.rating}/5{sample.board && ' · '+sample.board}{!windCompared && ' · 풍속 비교 제외'}</small></div>
          <ComparisonValues values={sample.values} unit={unit}/>
          {onOpenSession && <button type="button" onClick={()=>onOpenSession(sample.id)} aria-label={sample.date+' '+(sample.spotName||'스팟')+' 기록 열기'}>기록 열기</button>}
        </div>
      </li>)}</ul>
      <p className="condition-note">일지의 대표 환경값을 비교합니다. 비슷한 수치가 같은 서핑 경험을 보장하지 않습니다.</p>
    </details>}
  </>
}
function PersonalResults({rows,selected,onSelect,location,sessions,userId,now,loading,error,onOpenSession,rangeApi,history,board,onBoard}) {
  const range=useWaveRange(userId,rangeApi)
  const row=rows.find(row=>row.sampled_at===selected)
  const tides=!loading && !error?historicalTides(sessions,location,userId,now):[]
  const result=row?.personal
  const explicit=compareWaveRange(row?.wave_height,range.ready?range.range:null)
  return <>
    {rows.length>0 && <div className="forecast-personal-controls">
      <label>비교할 현지 시각<select value={selected} onChange={e=>onSelect(e.target.value)}>{rows.map(slot=><option key={slot.sampled_at} value={slot.sampled_at}>{forecastClock(slot,rows)}</option>)}</select></label>
      {!!history?.samples.length && <label>서핑보드<select value={board} onChange={e=>onBoard(e.target.value)}><option value="">전체 보드 기록</option>{boardNames(history.samples.map(s=>({board_name:s.board}))).map(name=><option key={name}>{name}</option>)}</select></label>}
    </div>}
    {row && <>
      <p><strong>{row.environment.status==='insufficient'?'환경 평가 정보 부족':'환경 '+row.environment.label}</strong></p>
      {explicit!=='unset' && <p>{explicitLabel[explicit]}</p>}
      {range.error && <p className="condition-note">{range.error}</p>}
      {loading?<p role="status">개인 기록을 불러오는 중입니다.</p>:error || !result?<p>개인 기록을 분석하지 못했습니다. 일반 예보는 계속 볼 수 있습니다.</p>:<>
        <p><strong>내 선호도 {preferenceLabels[result.preference]}</strong></p>
        {result.preference==='insufficient' && <p className="condition-note">이 시각의 파고 {formatSaved(row.wave_height,' m')} · 주기 {formatSaved(row.wave_period,' s')}</p>}
        <ul className="forecast-preference-reasons">{preferenceReasons(result).map(reason=><li key={reason}>{reason}</li>)}</ul>
        <small>전체 일지 {history.counts.total}개 · 분석 가능 {history.counts.valid}개{result.estimate.boardMode && ' · 선호 추정에 선택한 보드 기록 '+(result.estimate.local.count+result.estimate.global.count)+'개 사용'}</small>
        {result.preference==='insufficient' && result.matchCounts.total>0 && <details>
          <summary>분석 기준 보기</summary>
          <p className="condition-note">관련 기록 {result.estimate.evidence.count} / {result.diagnostics.minimum.count}개 · 유효 표본 {result.estimate.evidence.effective.toFixed(2)} / {result.diagnostics.minimum.effective} · 가중치 합계 {result.estimate.evidence.mass.toFixed(2)} / {result.diagnostics.minimum.mass}</p>
        </details>}
        {result.average!=null && <p className="condition-note">유사 기록 전체의 실제 평균 평점 {result.average.toLocaleString('ko-KR',{maximumFractionDigits:2})}/5{result.estimate.rating!=null && ' · 가중 선호 추정 '+result.estimate.rating.toLocaleString('ko-KR',{maximumFractionDigits:2})+'/5'}</p>}
        {result.estimate.global.count>0 && <p className="condition-note">다른 스팟의 해상 모델 수치가 같아도 실제 파도는 다를 수 있습니다.</p>}
        {result.estimate.boardFallback && <p className="condition-note">선택한 보드로 탄 유사 기록이 적어 전체 보드 기록을 사용했습니다.</p>}
        {preferenceConflict(explicit,result.preference) && <p>설정한 선호 범위와 과거 평점의 경향이 다릅니다. 설정은 변경하지 않았습니다.</p>}
        <HistoricalMatches result={result} row={row} rows={rows} onOpenSession={onOpenSession}/>
      </>}
    </>}
    {!rows.length && <p>선택한 날짜에 비교할 예보가 없습니다.</p>}
    {tides.length>0 && <details><summary>과거 물때 기록 {tides.length}회</summary><ul>{tides.slice(0,3).map(tide=><li key={tide.id}>{localParts(tide.started_at,tide.timezone || 'UTC').date}: {!tide.timezone && 'UTC · 시간대 미확인 · '}{tide.label || '물때 미입력'}{tide.convention && ' · '+(tideConventions[tide.convention] || tide.convention)}{tide.eventCount>0 && ' · 만·간조 기록 '+tide.eventCount+'건'}</li>)}</ul><p>과거 기록이며 미래 조석 예보나 평가에 사용하지 않습니다.</p></details>}
  </>
}
export default function PersonalForecast({open,onToggle,...props}) {
  return <details className="forecast-personal" id="forecast-personal-analysis" open={open} onToggle={event=>onToggle(event.currentTarget.open)}>
    <summary id="forecast-personal-summary">내 선호도 분석</summary>
    {open && <ScreenBoundary fallback={<p role="alert">개인 기록과 비교하지 못했습니다. 일반 예보는 계속 볼 수 있습니다.</p>}><PersonalResults {...props}/></ScreenBoundary>}
  </details>
}
