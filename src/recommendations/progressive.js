import {preferenceHistory} from './model.js'
import {conditionRecord} from '../journal/savedConditions.js'
import {sessionParts} from '../lib/timezones.js'
import {nameKey} from '../journal/suggestions.js'
import {fromKnots} from '../lib/windUnits.js'
import {compareWaveRange} from '../preferences/waveRange.js'

export const progressiveConfig=Object.freeze({
  heightScale:.65,periodScale:3,windScale:10,missingWindWeight:.85,minSimilarity:.35,
  recencyHalfLifeDays:365,recencyFloor:.45,localK:4,minCount:4,minEffective:3,minMass:1.5,
  likeAt:3.75,dislikeAt:2.5,
})
const measurement=(value,max,min=0)=>Number.isFinite(value) && value>=min && value<=max
const waveReady=row=>measurement(row?.wave_height,50) && measurement(row?.wave_period,100,1)
const waveRating=value=>Number.isInteger(value) && value>=1 && value<=5
const intentional=new Set(['confirmed','modified'])

export function personalSamples(sessions,userId,now,{includeLegacyDirections=false}={}) {
  const owned=new Map(sessions.filter(s=>userId && s.user_id===userId && s.id).map(s=>[s.id,s]))
  const counts={total:owned.size,valid:0,default:0,unknown:0,incompatible:0}
  const rated=[]
  for(const s of owned.values()){
    const end=Date.parse(s.ended_at)
    if(!Number.isFinite(end)||end>now||!waveRating(s.wave_rating))continue
    const intent=conditionRecord(s.conditions).rating_intent?.wave_rating
    if(!intentional.has(intent)){counts[intent==='default'?'default':'unknown']++;continue}
    rated.push(s)
  }
  // Reuse the representative saved condition selection; never count hourly snapshots as ratings.
  const samples=preferenceHistory(rated,userId,now).flatMap(row=>{
    if(!waveReady(row.values))return []
    const s=owned.get(row.id)
    let savedPoint=null
    try {
      const point=JSON.parse(conditionRecord(s.conditions).context)
      if(Number.isFinite(point[0])&&Number.isFinite(point[1]))savedPoint=point.slice(0,2)
    }catch{/* Unknown point supplies no coordinate evidence. */}
    return [{
      id:row.id,spotId:row.spotId,rating:row.rating,date:sessionParts(s).date,started:Date.parse(s.started_at),ended:Date.parse(s.ended_at),savedPoint,
      spotName:s.spot?.user_id===userId?s.spot.name:null,board:row.board,boardKey:row.boardKey,
      values:{wave_height:row.values.wave_height,wave_period:row.values.wave_period,wind_speed:row.values.wind_speed},
      ...(includeLegacyDirections && {legacyDirections:{wind_direction:row.values.wind_direction,swell_direction:row.values.swell_direction}}),
    }]
  })
  counts.valid=samples.length
  counts.incompatible=rated.length-samples.length
  return {samples,counts}
}
export function comparableConditions(forecast,sample,config=progressiveConfig) {
  if(!waveReady(forecast)||!waveReady(sample.values))return null
  const dx=(forecast.wave_height-sample.values.wave_height)/config.heightScale
  const dy=(forecast.wave_period-sample.values.wave_period)/config.periodScale
  if(Math.max(Math.abs(dx),Math.abs(dy))>1.8)return null
  const windKnown=measurement(forecast.wind_speed_kn,300)&&measurement(sample.values.wind_speed,150)
  const delta=windKnown?Math.abs(fromKnots(forecast.wind_speed_kn)-sample.values.wind_speed)/fromKnots(config.windScale):0
  const similarity=Math.exp(-.5*((dx**2+dy**2)/2+.4*delta**2))
  return similarity>=config.minSimilarity?{similarity,coverage:windKnown?1:config.missingWindWeight,windCompared:windKnown}:null
}
function samePlace(sample,location) {
  return location.spotIds?.includes(sample.spotId) &&
    (!sample.savedPoint || sample.savedPoint[0]===Number(location.latitude) && sample.savedPoint[1]===Number(location.longitude))
}
export function retrieveComparisons(forecast,location,samples,now,config=progressiveConfig) {
  const seen=new Set()
  return samples.flatMap(sample=>{
    if(!Number.isFinite(sample.ended)||sample.ended>now||seen.has(sample.id)||!waveRating(sample.rating))return []
    const result=comparableConditions(forecast,sample,config)
    if(!result)return []
    seen.add(sample.id)
    const recency=Math.max(config.recencyFloor,2**(-Math.max(0,now-sample.ended)/(config.recencyHalfLifeDays*86400000)))
    return [{sample,local:!!samePlace(sample,location),similarity:result.similarity,windCompared:result.windCompared,weight:result.similarity*result.coverage*recency}]
  })
}
function summarize(evidence) {
  const mass=evidence.reduce((sum,x)=>sum+x.weight,0),squares=evidence.reduce((sum,x)=>sum+x.weight**2,0)
  return {count:evidence.length,mass,effective:squares?mass**2/squares:0,rating:mass?evidence.reduce((sum,x)=>sum+x.sample.rating*x.weight,0)/mass:null}
}
function evidenceGaps(data,config) {
  const gaps=[]
  if(data.count<config.minCount)gaps.push('too_few_matches')
  if(data.effective<config.minEffective)gaps.push('low_effective_sample')
  if(data.mass<config.minMass)gaps.push('low_weight')
  return gaps
}
const adequate=(data,config)=>!evidenceGaps(data,config).length
export function estimatePreference(evidence,board='',config=progressiveConfig) {
  const key=nameKey(board),subset=key?evidence.filter(x=>x.sample.boardKey===key):[]
  const useBoard=!!key&&adequate(summarize(subset),config)
  const used=useBoard?subset:evidence
  const local=summarize(used.filter(x=>x.local)),global=summarize(used.filter(x=>!x.local))
  const both=local.count>0&&global.count>0
  const localWeight=both?local.mass/(local.mass+Math.min(config.localK,global.mass)):local.count?1:0
  const evidenceSummary=summarize(used)
  const gaps=evidenceGaps(evidenceSummary,config)
  const rating=gaps.length?null:both?local.rating*localWeight+global.rating*(1-localWeight):local.rating??global.rating
  return {rating,local,global,localWeight,localAdequate:adequate(local,config),boardMode:useBoard,boardFallback:!!key&&!useBoard,
    evidence:{count:evidenceSummary.count,mass:evidenceSummary.mass,effective:evidenceSummary.effective},gaps,
    disagreement:used.some(x=>x.sample.rating>=4)&&used.some(x=>x.sample.rating<=2),
    windCompared:used.filter(x=>x.windCompared).length}
}
export function similarSessions(evidence,limit=4) {
  const order=evidence.slice().sort((a,b)=>(b.similarity+(b.local ? .08 : 0))-(a.similarity+(a.local ? .08 : 0)) || b.sample.ended-a.sample.ended || a.sample.id.localeCompare(b.sample.id))
  const best=order.slice(0,limit)
  if(limit>=2 && best.length>=2){
    const contrasts=[order.find(x=>x.sample.rating>=4),order.find(x=>x.sample.rating<=2)].filter(Boolean)
    if(contrasts.length===2)for(const contrast of contrasts){
      if(best.some(item=>contrast.sample.rating>=4?item.sample.rating>=4:item.sample.rating<=2))continue
      const swap=best.findLastIndex(item=>!contrasts.includes(item))
      if(swap>=0)best[swap]=contrast
    }
  }
  return best
}
export const preferenceLabels={high:'높음',moderate:'보통',low:'낮음',insufficient:'분석 부족'}
export function personalAssessment(forecast,location,samples,{now,board='',range,config=progressiveConfig,historyCounts}){
  const evidence=retrieveComparisons(forecast,location,samples,now,config)
  const estimate=estimatePreference(evidence,board,config),explicit=compareWaveRange(forecast.wave_height,range)
  const preference=estimate.rating==null?'insufficient':estimate.rating>=config.likeAt?'high':estimate.rating<=config.dislikeAt?'low':'moderate'
  const conflict=preferenceConflict(explicit,preference)
  const sameSpot=evidence.filter(item=>item.local).length
  const matchCounts={total:evidence.length,sameSpot,crossSpot:evidence.length-sameSpot}
  const average=evidence.length?evidence.reduce((sum,item)=>sum+item.sample.rating,0)/evidence.length:null
  const codes=preference!=='insufficient'?[]:!waveReady(forecast)?['forecast_conditions_missing']:
    !samples.length?(historyCounts?.incompatible?['history_conditions_unavailable']:['no_eligible_history']):
      !evidence.length?['no_relevant_matches']:estimate.gaps
  const diagnostics={codes,eligibleCount:samples.length,minimum:{count:config.minCount,effective:config.minEffective,mass:config.minMass}}
  return {explicit,preference,conflict,estimate,matchCounts,average,diagnostics,matches:similarSessions(evidence)}
}
export function preferenceConflict(explicit,preference) {
  return explicit==='outside'&&preference==='high' || explicit==='inside'&&preference==='low'
}
export function preferenceReasons(result) {
  const {estimate,preference,diagnostics}=result
  if(preference==='insufficient')return diagnostics.codes.map(code=>({
    forecast_conditions_missing:'이 시각의 파고 또는 주기 정보가 없거나 유효하지 않아 분석할 수 없습니다.',
    history_conditions_unavailable:'평가를 남긴 기록이 있지만 예보와 비교할 수 있는 저장 파고·주기가 없거나 기록을 사용할 수 없습니다.',
    no_eligible_history:'예보와 비교할 수 있는 과거 기록이 없습니다. 직접 입력하거나 확인한 파도 평점이 필요합니다.',
    no_relevant_matches:'이 시각의 예보 조건과 비교할 만큼 비슷한 기록이 없습니다.',
    too_few_matches:'비교 가능한 기록은 '+estimate.evidence.count+'개이며, 분석에는 최소 '+diagnostics.minimum.count+'개가 필요합니다.',
    low_effective_sample:'일부 기록에 비교 근거가 집중되어 선호도를 판단하기 어렵습니다.',
    low_weight:'비슷한 기록은 있지만 조건의 차이, 풍속 정보 부족, 기록이 지난 기간 등을 고려한 비교 근거가 부족합니다.',
  })[code])
  const reasons=[{
    high:'파고와 주기가 함께 비슷한 기록에서 파도 평점이 대체로 높았습니다.',
    moderate:'파고와 주기가 함께 비슷한 기록의 가중 평점은 중간 범위였습니다.',
    low:'파고와 주기가 함께 비슷한 기록에서 파도 평점이 대체로 낮았습니다.',
  }[preference]]
  if(estimate.disagreement)reasons.push('비슷한 조건에 4~5점과 1~2점 기록이 모두 있어 과거 평가가 엇갈립니다.')
  if(estimate.windCompared>0)reasons.push('양쪽 풍속을 확인할 수 있는 '+estimate.windCompared+'개 기록은 풍속 차이도 비교했습니다.')
  else reasons.push('비교할 수 있는 풍속 쌍이 없어 파고와 주기로만 비교했습니다.')
  if(estimate.global.count>0)reasons.push(!estimate.localAdequate
      ? '해당 스팟의 기록이 부족해 다른 해변에서의 서핑 경험을 함께 반영했습니다.'
      : '같은 스팟과 다른 스팟의 기록을 중복 없이 반영했습니다.')
  return reasons
}
export const preferredSlots=rows=>rows.filter(row=>row.environment?.status==='good' && row.personal?.preference==='high')
