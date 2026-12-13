import {directionSeparation,spotFactors,verifiedSpot} from './spotEnvironment.js'
export {directionSeparation} from './spotEnvironment.js'
// Versioned generic heuristics, not calibrated surf quality or safety limits.
export const environmentConfig=Object.freeze({
  version:'13.1',weights:{wind:0.40,wave:0.50,composition:0.10},
  wind:[[0,1],[5,1],[10,.76],[15,.46],[20,.2],[30,0]],
  gust:[[0,1],[12,1],[20,.64],[27,.35],[35,.08],[45,0]],
  height:[[0,0],[.25,.1],[.6,.85],[1.6,1],[2.4,.65],[3.5,.2],[5,0]],
  period:[[0,0],[4,.3],[7,.8],[10,1],[14,1],[18,.72],[24,.4],[40,.1]],
  energy:[[0,1],[35,1],[65,.68],[110,.38],[180,.12]],
  priorHours:3,priorMinimum:2,priorStrong:15,priorWarnAt:10,priorPenalty:.10,
  flat:.25,large:3.5,highEnergy:110,strongWind:20,highGust:27,
  mixedAngle:45,mixedHeightRatio:.35,mixedStrengthRatio:.20,
  windWaveShare:.4,swellShare:.7,good:.72,fair:.45,
  onshorePenalty:.14,estimatedOnshorePenalty:.04,onshoreSpeedScale:18,
})
const valid=(v,max,min=0)=>typeof v==='number' && Number.isFinite(v) && v>=min && v<=max
const value=(v,max,min)=>valid(v,max,min)?v:null
function curve(x,points) {
  if(x<=points[0][0])return points[0][1]
  for(let i=1;i<points.length;i++){
    const [b,y]=points[i],[a,z]=points[i-1]
    if(x<=b)return z+(y-z)*(x-a)/(b-a)
  }
  return points.at(-1)[1]
}
export function environmentalFeatures(row,preceding=[],config=environmentConfig) {
  const h=value(row.wave_height,40),period=value(row.wave_period,60,1)
  const wind=value(row.wind_speed_kn,300),gust=value(row.wind_gust_kn,300)
  const swell=value(row.swell_height,40),swellPeriod=value(row.swell_period,60,1),windWave=value(row.wind_wave_height,40)
  const secondary=value(row.secondary_swell_height,40),secondaryPeriod=value(row.secondary_swell_period,60,1)
  const energyProxy=swell!=null && swellPeriod!=null ? swell**2*swellPeriod : null
  const denominator=swell!=null && windWave!=null ? swell**2+windWave**2 : 0
  const swellContribution=denominator>0?swell**2/denominator:null
  const separation=directionSeparation(row.swell_direction,row.secondary_swell_direction)
  const heightRatio=swell>0 && secondary!=null ? secondary/swell:null
  const strengthRatio=energyProxy>0 && secondary!=null && secondaryPeriod!=null?secondary**2*secondaryPeriod/energyProxy:null
  const t=Date.parse(row.sampled_at),prior=new Map()
  for(const s of preceding) {
    const delta=t-Date.parse(s.sampled_at)
    if(delta>0 && delta<=config.priorHours*3600000 && valid(s.wind_speed_kn,300))prior.set(s.sampled_at,s.wind_speed_kn)
  }
  const priorMean=prior.size>=config.priorMinimum?[...prior.values()].reduce((a,b)=>a+b,0)/prior.size:null
  return {h,period,wind,gust,energyProxy,swellContribution,separation,heightRatio,strengthRatio,priorMean,priorCount:prior.size}
}
export const environmentReasons={
  core_wave:'파고 또는 파도 주기 예보가 부족합니다.',
  core_wind:'지속 풍속 예보가 부족합니다.',
  weak_wind:'지속 풍속이 비교적 낮습니다.',
  strong_wind:'지속 풍속이 높게 예보됩니다.',
  strong_gust:'강한 돌풍이 예보됩니다.',
  gust_unknown:'돌풍 예보가 없습니다.',
  prior_chop:'직전 시간대의 강한 바람으로 표면이 아직 거칠 수 있습니다.',
  flat:'해상 모델 파고가 매우 낮습니다.',
  large:'해상 모델 파고 또는 너울 강도 지표가 높습니다.',
  short_period:'파도 주기가 짧습니다.',
  wind_wave:'비교 가능한 성분에서 풍파 비중이 높습니다.',
  swell:'비교 가능한 성분에서 주 너울 비중이 높습니다.',
  mixed:'서로 다른 방향의 너울이 함께 나타나 현장 상태의 불확실성이 큽니다.',
  orientation_unknown:'해변 방향 정보가 없어 풍향의 영향을 판단할 수 없습니다.',
  wind_onshore:'바다에서 해안으로 부는 온쇼어 성분이 있습니다.',
  wind_offshore:'육지에서 바다로 부는 오프쇼어 성분이 있습니다.',
  wind_sideshore:'해안선을 따라 부는 사이드쇼어에 가깝습니다.',
  wind_calm:'지속풍이 약해 방향을 분류하지 않습니다.',
  wind_direction_unknown:'이 시각에는 해안 기준 풍향을 확인할 수 없습니다.',
}
export function assessEnvironment(row,{preceding=[],location=null,registry,coast,config=environmentConfig}={}) {
  const features=environmentalFeatures(row,preceding,config)
  const {h,period,wind,gust,energyProxy,swellContribution,separation,heightRatio,strengthRatio,priorMean}=features
  const windAvailable=wind!=null,waveAvailable=h!=null&&period!=null
  const verified=verifiedSpot(location,registry)
  const estimate=coast?.status==='estimated' && coast.coordinates && coast.coordinates.latitude===location?.latitude &&
    coast.coordinates.longitude===location?.longitude && Number.isFinite(coast.seawardBearing) &&
    coast.seawardBearing>=0 && coast.seawardBearing<360 && coast.source
    ? coast : null
  const meta=verified??estimate
  const spot=spotFactors(row,meta)
  const maxOnshore=verified?config.onshorePenalty:estimate?.scoringEligible?(config.estimatedOnshorePenalty??0):0
  const onshore=spot.wind?.kind==='onshore'?maxOnshore*(1-spot.wind.angle/45)*Math.min(1,wind/config.onshoreSpeedScale):0
  const residual=windAvailable && wind<config.priorWarnAt && priorMean!=null && priorMean>=config.priorStrong
  const windScore=windAvailable?Math.max(0,Math.min(curve(wind,config.wind),gust==null?1:curve(gust,config.gust))-(residual?config.priorPenalty:0)-onshore):null
  const waveScore=waveAvailable?Math.min(curve(h,config.height)*curve(period,config.period),energyProxy==null?1:curve(energyProxy,config.energy)):null
  const scores={wind:windScore,wave:waveScore,composition:swellContribution==null?null:.3+.7*swellContribution}
  const supported=Object.keys(scores).filter(k=>scores[k]!=null)
  const weight=supported.reduce((sum,k)=>sum+config.weights[k],0)
  const coverage={weight,core:{wind:windAvailable,wave:waveAvailable},gust:gust!=null,composition:swellContribution!=null,
    precedingWind:priorMean!=null,orientationAvailable:!!meta,directionalAssessment:spot.wind!=null && spot.wind.kind!=='calm',
    directionalScoringEligible:maxOnshore>0}
  const codes=[]
  if(!waveAvailable)codes.push('core_wave')
  if(!windAvailable)codes.push('core_wind')
  const flat=h!=null && h<=config.flat,large=h!=null && h>=config.large || energyProxy!=null && energyProxy>=config.highEnergy
  const strong=windAvailable && wind>=config.strongWind,gusty=gust!=null && gust>=config.highGust
  if(flat)codes.push('flat')
  if(large)codes.push('large')
  if(strong)codes.push('strong_wind')
  if(gusty)codes.push('strong_gust')
  if(residual)codes.push('prior_chop')
  if(period!=null && period<5 && !flat)codes.push('short_period')
  if(swellContribution!=null && swellContribution<=config.windWaveShare)codes.push('wind_wave')
  if(separation!=null && separation>=config.mixedAngle && heightRatio!=null && heightRatio>=config.mixedHeightRatio &&
    strengthRatio!=null && strengthRatio>=config.mixedStrengthRatio)codes.push('mixed')
  if(swellContribution!=null && swellContribution>=config.swellShare)codes.push('swell')
  if(windAvailable && wind<=5 && !gusty && !residual)codes.push('weak_wind')
  if(gust==null)codes.push('gust_unknown')
  if(!meta)codes.push('orientation_unknown')
  else codes.push(spot.wind?'wind_'+spot.wind.kind:'wind_direction_unknown')
  let score=waveAvailable&&windAvailable&&weight>0?supported.reduce((sum,k)=>sum+scores[k]*config.weights[k],0)/weight:null
  if(score!=null && (flat || large || strong || gusty))score=Math.min(score,config.fair-.01)
  const status=score==null?'insufficient':score>=config.good?'good':score>=config.fair?'fair':'poor'
  return {version:config.version,status,label:{insufficient:'평가 정보 부족',good:'양호',fair:'보통',poor:'불리'}[status],
    score,features,coverage,codes,spot,source:meta?.source.name??null,
    orientation:verified?{status:'verified',seawardBearing:verified.seawardBearing}:estimate??(coast?.status==='estimated'?null:coast)??{status:'unavailable'}}
}
