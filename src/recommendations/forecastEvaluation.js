import {assessEnvironment} from './environment.js'
import {estimatePreference,retrieveComparisons} from './progressive.js'
import {toKnots} from '../lib/windUnits.js'
import {preferenceProfile,scoreForecast} from './model.js'

// Use owner-filtered personalSamples with includeLegacyDirections for the legacy baseline.
export function forecastEvaluation(samples,{since,holdoutSpot=null}={}) {
  if(!Number.isFinite(since))throw new Error('A finite holdout start is required')
  const targets=samples.filter(row=>row.started>=since && (holdoutSpot==null || row.spotId===holdoutSpot))
  const predictions=[]
  const coverage={personal:0,general:0,mean:0,legacy:0}
  const strata={unvisited:{eligible:0,estimated:0},sparse:{eligible:0,estimated:0},established:{eligible:0,estimated:0}}
  for(const target of targets) {
    const training=samples.filter(row=>row.ended<since && row.ended<target.started && row.id!==target.id && (holdoutSpot==null || row.spotId!==holdoutSpot))
    const local=training.filter(row=>row.spotId===target.spotId).length
    const group=strata[local===0?'unvisited':local<4?'sparse':'established']
    group.eligible++
    const forecast={...target.values,wind_speed_kn:toKnots(target.values.wind_speed)}
    const general=assessEnvironment(forecast).score
    if(general!=null)coverage.general++
    if(!training.length)continue
    const location={spotIds:[target.spotId],latitude:target.savedPoint?.[0],longitude:target.savedPoint?.[1]}
    const personal=estimatePreference(retrieveComparisons(forecast,location,training,target.started)).rating
    const legacyTraining=training.map(row=>({...row,values:{...row.values,...row.legacyDirections}}))
    const legacy=scoreForecast({...target.values,...target.legacyDirections},preferenceProfile(legacyTraining,location)).score
    if(personal!=null){coverage.personal++;group.estimated++}
    if(legacy!=null)coverage.legacy++
    coverage.mean++
    if(personal==null || general==null)continue
    predictions.push({actual:target.rating,personal,general:1+4*general,mean:training.reduce((sum,row)=>sum+row.rating,0)/training.length,legacy:legacy==null?null:1+4*legacy})
  }
  function metricsFor(rows,keys) {
    return Object.fromEntries(keys.map(key=>{
      let concordant=0,pairs=0
      for(let i=0;i<rows.length;i++)for(let j=0;j<i;j++){
        const a=rows[i],b=rows[j]
        if(a.actual===b.actual)continue
        const change=(a.actual-b.actual)*(a[key]-b[key]);pairs++
        concordant+=change>0?1:change===0?.5:0
      }
      const mae=rows.length?rows.reduce((sum,row)=>sum+Math.abs(row[key]-row.actual),0)/rows.length:null
      return [key,{mae,pairAgreement:pairs?concordant/pairs:null}]
    }))
  }
  const keys=['personal','general','mean']
  const legacyRows=predictions.filter(row=>row.legacy!=null)
  return {eligible:targets.length,compared:predictions.length,coverage,strata,metrics:metricsFor(predictions,keys),
    legacyComparison:{compared:legacyRows.length,metrics:metricsFor(legacyRows,[...keys,'legacy'])}}
}
