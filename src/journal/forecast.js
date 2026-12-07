import { contextKey, conditionFields } from './conditionModel.js'
import { retainedInputs, relevantHourly, resetAutomaticValues, unresolvedSources } from './conditionPersistence.js'
import { apiWind, markWindStorage, normalizeWindRecord } from '../lib/windUnits.js'
import { clockBoundaries } from '../lib/timezones.js'
const hour = 3600000
export function forecastRange(start, end, timezone='Asia/Seoul') {
  const a = Date.parse(start), b = Date.parse(end)
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a || b-a > 31*24*hour) return []
  return clockBoundaries(new Date(a).toISOString(),new Date(b).toISOString(),timezone).map(value=>{
    const forecast_at=new Date(value).toISOString()
    return {id:'forecast:'+forecast_at,forecast_at}
  })
}
export function forecastState(state, ranges, ctx) {
  state=normalizeWindRecord(state)
  const condition_hourly=relevantHourly(state.condition_hourly,ranges,ctx)
  const forecast=ranges.map(range=>{
    const row={...range,api_values:{}}
    for(const key of Object.keys(conditionFields)) row[key]=null
    for(const group of condition_hourly) {
      const sample=group.rows.find(item=>Date.parse(item.sampled_at)===Date.parse(range.forecast_at))
      if(!sample) continue
      for(const key of group.fields) {
        const spec=conditionFields[key], normalized=key==='wind_speed' ? apiWind(sample[key],group.metadata,sample.wind_speed_review) : null, value=normalized ? normalized.value : sample[key]
        row[key]=typeof value==='number' && value>=spec.min && value<=spec.max ? value : null
        row.api_values[key]={...group.metadata,...normalized,value:row[key],sampled_at:sample.sampled_at}
      }
    }
    return markWindStorage(row,'exact-hourly-sample')
  })
  return {...resetAutomaticValues(state,ctx),context:ctx,condition_intervals:retainedInputs(state.condition_intervals),condition_hourly:[...unresolvedSources(state.condition_hourly),...condition_hourly],_forecast:forecast}
}
export function forecastRequest(start,end,spot,timezone='Asia/Seoul') {
  const ranges=forecastRange(start,end,timezone)
  if (!ranges.length) return null
  const started_at=ranges[0].forecast_at
  const ended_at=new Date(Date.parse(ranges.at(-1).forecast_at)+hour).toISOString()
  return { started_at,ended_at,context:contextKey(spot,started_at,ended_at) }
}
export function currentManualIntervals(state,start,end) {
  return retainedInputs(state.condition_intervals)
}
