import { conditionRecord, savedConditionRows } from '../journal/savedConditions.js'
import { sessionWind } from '../journal/statisticsModel.js'
import { forecastRange } from '../journal/forecast.js'
import { cleanName, nameKey } from '../journal/suggestions.js'
import { fromKnots } from '../lib/windUnits.js'
import { sessionTimezone } from '../lib/timezones.js'

const finite=value=>typeof value==='number' && Number.isFinite(value)
const fields=['wave_height','wave_period','wind_speed','wind_direction','swell_direction']
export const recommendationConfig=Object.freeze({
  weights:{wave_height:0.35,wave_period:0.25,wind_speed:0.20,wind_direction:0.10,swell_direction:0.10},
  scales:{wave_height:0.75,wave_period:3,wind_speed:fromKnots(8),wind_direction:90,swell_direction:90},
  minLocal:5,minFavorable:3,minGeneral:5,recommended:0.75,moderate:0.5,minCoverage:0.8,
})
export const circularDistance=(a,b)=>Math.min(Math.abs(a-b)%360,360-Math.abs(a-b)%360)
export function preferenceHistory(sessions,userId,now=Date.now()) {
  const seen=new Set(),result=[]
  for(const session of sessions) {
    const start=Date.parse(session.started_at),end=Date.parse(session.ended_at)
    if(!userId || session.user_id!==userId || !session.id || seen.has(session.id) || session.conditionsError || !Number.isFinite(start) || !(end>start) || end>now || !sessionTimezone(session)) continue
    seen.add(session.id)
    const middle=(start+end)/2,ranges=forecastRange(session.started_at,session.ended_at,sessionTimezone(session))
    const first=Date.parse(ranges[0]?.forecast_at),last=Date.parse(ranges.at(-1)?.forecast_at)
    const rows=savedConditionRows(session).map(row=>({row,time:row.timestamp ? Date.parse(row.timestamp) : middle}))
      .filter(({row,time})=>(!row.timestamp || time>=first && time<=last) && fields.some(key=>finite(row.values[key])))
      .sort((a,b)=>Math.abs(a.time-middle)-Math.abs(b.time-middle) || a.time-b.time)
    const values={...rows[0]?.row.values,wind_speed:sessionWind(session).value}
    const rating=Number.isInteger(session.wave_rating) && session.wave_rating>=1 && session.wave_rating<=5 ? session.wave_rating : null
    result.push({id:session.id,spotId:session.spot_id,board:cleanName(session.board_name),boardKey:nameKey(session.board_name),rating,values})
  }
  return result
}
const useful=row=>finite(row.values.wave_height) && finite(row.values.wave_period)
const favorable=rows=>rows.filter(r=>r.rating>=4 && useful(r))
export function historicalTides(sessions,location,userId,now=Date.now()) {
  const seen=new Set()
  return sessions.filter(s=>{
    if(s.user_id!==userId || !location.spotIds.includes(s.spot_id) || seen.has(s.id) || !(Date.parse(s.ended_at)<=now)) return false
    seen.add(s.id);return true
  }).flatMap(s=>{
    const c=conditionRecord(s.conditions),events=Array.isArray(c.tide_events) ? c.tide_events : []
    return c.tide_cycle_label || events.length ? [{id:s.id,started_at:s.started_at,timezone:sessionTimezone(s),label:c.tide_cycle_label || null,convention:c.tide_convention || null,eventCount:events.length}] : []
  }).sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at))
}
export function preferenceProfile(history,location,board='',config=recommendationConfig) {
  const local=history.filter(row=>location.spotIds.includes(row.spotId)),rated=local.filter(r=>r.rating!=null && useful(r))
  const boardRows=rated.filter(r=>r.boardKey===nameKey(board)),boardGood=favorable(boardRows),good=favorable(rated)
  if(board && boardRows.length>=config.minLocal && boardGood.length>=config.minFavorable) return {mode:'board',references:boardGood,localCount:rated.length,board,boardFallback:false}
  if(rated.length>=config.minLocal && good.length>=config.minFavorable) return {mode:'local',references:good,localCount:rated.length,boardFallback:!!board}
  const general=favorable(history)
  if(general.length>=config.minGeneral && new Set(general.map(r=>r.spotId)).size>=2) return {mode:'general',references:general,localCount:rated.length,boardFallback:!!board}
  return {mode:'insufficient',references:[],localCount:rated.length,boardFallback:!!board}
}
const matching={
  wave_height:'과거 높은 평가를 남긴 파고와 비슷합니다.',
  wave_period:'과거 높은 평가를 남긴 파도 주기와 비슷합니다.',
  wind_speed:'과거 높은 평가를 남긴 풍속과 비슷합니다.',
  wind_direction:'이 스팟에서 높게 평가한 풍향과 비슷합니다.',
  swell_direction:'이 스팟에서 높게 평가한 스웰 방향과 비슷합니다.',
}
export function scoreForecast(values,profile,config=recommendationConfig) {
  const base={score:null,support:0,mode:profile.mode,metrics:{},reasons:[]}
  if(!finite(values.wave_height) || !finite(values.wave_period)) return {...base,status:'unavailable',label:'예보 정보 부족',reasons:['파고 또는 파도 주기 예보가 없습니다.']}
  if(profile.mode==='insufficient') return {...base,status:'insufficient',label:'개인 기록 부족',reasons:['이 스팟의 높은 파도 평점 기록이 아직 부족합니다.']}
  const general=profile.mode==='general',keys=fields.filter(k=>!general || !k.endsWith('direction')),metrics={},support=new Set()
  for(const key of keys) {
    const refs=profile.references.filter(r=>finite(r.values[key]))
    if(!finite(values[key]) || refs.length<config.minFavorable) continue
    const differences=refs.map(r=>key.endsWith('direction') ? circularDistance(values[key],r.values[key]) : Math.abs(values[key]-r.values[key]))
    const similarity=differences.reduce((sum,d)=>sum+Math.max(0,1-d/config.scales[key]),0)/refs.length
    metrics[key]={similarity,count:refs.length,mean:key.endsWith('direction') ? null : refs.reduce((sum,r)=>sum+r.values[key],0)/refs.length}
    for(const row of refs) support.add(row.id)
  }
  if(!metrics.wave_height || !metrics.wave_period) return {...base,status:'insufficient',label:'개인 기록 부족',reasons:['비교할 수 있는 파고·주기 기록이 부족합니다.']}
  const available=Object.keys(metrics),weight=available.reduce((sum,k)=>sum+config.weights[k],0)
  const total=keys.reduce((sum,k)=>sum+config.weights[k],0),coverage=weight/total
  const score=available.reduce((sum,k)=>sum+metrics[k].similarity*config.weights[k],0)/weight
  const sufficientCoverage=coverage+1e-9>=config.minCoverage
  const status=general ? 'insufficient' : score>=config.recommended && sufficientCoverage && metrics.wind_speed ? 'recommended' : score>=config.moderate ? 'moderate' : 'low'
  const reasons=[]
  if(general) reasons.push('이 스팟의 기록이 부족해 다른 스팟 기록을 참고했습니다.')
  if(profile.mode==='board') reasons.push(profile.board+'로 탄 과거 기록을 비교했습니다.')
  else if(profile.boardFallback) reasons.push('선택한 보드의 기록이 부족해 보드를 구분하지 않았습니다.')
  const strongest=available.slice().sort((a,b)=>metrics[b].similarity-metrics[a].similarity || config.weights[b]-config.weights[a])[0]
  const weakest=available.slice().sort((a,b)=>metrics[a].similarity-metrics[b].similarity || config.weights[b]-config.weights[a])[0]
  if(metrics[strongest].similarity>=config.recommended) reasons.push(matching[strongest])
  if(metrics[weakest].similarity<config.moderate) {
    reasons.push(weakest==='wave_period' && values.wave_period<metrics[weakest].mean ? '과거 높게 평가한 주기보다 짧습니다.' : ({wave_height:'파고가',wave_period:'파도 주기가',wind_speed:'풍속이',wind_direction:'풍향이',swell_direction:'스웰 방향이'}[weakest])+' 과거 높게 평가한 조건과 다릅니다.')
  }
  if(!reasons.length) reasons.push('과거 높은 평가의 조건과 일부만 비슷합니다.')
  if(!metrics.wind_speed) reasons.push('풍속 비교 자료가 없어 추천을 제한했습니다.')
  else if(!sufficientCoverage) reasons.push('비교 가능한 환경값이 부족해 추천을 제한했습니다.')
  return {...base,score:general ? Math.min(score,config.recommended-0.01) : score,support:support.size,status,label:{recommended:'추천',moderate:'보통 적합',low:'낮은 적합도',insufficient:'개인 기록 부족 · 참고 예보'}[status],metrics,reasons}
}
export function rankRecommendations(rows,sort='time') {
  const priority={recommended:0,moderate:1,low:2,insufficient:3,unavailable:4}
  return rows.slice().sort((a,b)=>(sort==='recommended' ? priority[a.result.status]-priority[b.result.status] || (b.result.score ?? -1)-(a.result.score ?? -1) : 0) || Date.parse(a.sampled_at)-Date.parse(b.sampled_at) || a.location.name.localeCompare(b.location.name,'ko'))
}
