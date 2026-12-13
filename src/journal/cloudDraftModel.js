const hour=3_600_000,day=24*hour
export function remainingDraftTime(expiresAt,serverNow,elapsed=0) {
  const time=Date.parse(expiresAt)-Date.parse(serverNow)-Math.max(0,elapsed)
  if(!Number.isFinite(time)||time<=0)return null
  if(time>=day)return Math.ceil(time/day)+'일 후 삭제'
  if(time>=hour)return Math.ceil(time/hour)+'시간 후 삭제'
  return '오늘 삭제 예정'
}

// Forecast fetches are not user edits. Keep entered values and their provenance,
// but leave transient forecast data to the ordinary prefill on reopening.
export function editableDraftEnvironment(state,intent) {
  const manualFields=state.manual_fields??[]
  return {intent,state:{
    ...Object.fromEntries(manualFields.map(key=>[key,state[key]??null])),
    manual_fields:manualFields,manual_origins:state.manual_origins??{},
    api_values:Object.fromEntries(Object.entries(state.api_values??{}).filter(([key])=>
      manualFields.includes(key)||(key==='_wind_speed_storage'&&manualFields.includes('wind_speed')))),
    condition_intervals:(state.condition_intervals??[]).filter(row=>row.manual_fields?.length||Object.keys(row.manual_origins??{}).length),
    wetsuit:state.wetsuit??'',tide_events:state.tide_events??[],
    tide_cycle_label:state.tide_cycle_label??null,tide_convention:state.tide_convention??null,
  }}
}
