import { authenticatedClient, execute, result, mutationRow } from './dataAccess.js'
import { conditionFields } from '../journal/conditionModel.js'
import { serializeIntervals } from '../journal/intervals.js'
import { serializeTides, tideCycle } from '../journal/tides.js'
import { forecastRange, forecastState } from '../journal/forecast.js'

export function getConditions(id) {
  return execute(async () => {
    const { client } = await authenticatedClient()
    return result(client.from('surf_session_conditions').select('*').eq('session_id', id).maybeSingle())
  })
}
export function listWetsuits() {
  return execute(async () => {
    const { client } = await authenticatedClient()
    return result(client.from('surf_session_conditions').select('wetsuit').not('wetsuit', 'is', null).limit(1000))
  })
}
export function conditionPayload(state,intent) {
    let ranges=[]
    try { const context=JSON.parse(state.context); ranges=forecastRange(context[2],context[3],state._timezone || 'Asia/Seoul') } catch { /* No location means no automatic source data. */ }
    state=forecastState(state,ranges,state.context || '')
    const fields = Object.fromEntries(Object.keys(conditionFields).map(k => [k, state[k] === '' || state[k] == null ? null : Number(state[k])]))
    return {
      ...fields, wetsuit: state.wetsuit || null,
      api_values: state.api_values || {}, manual_fields: state.manual_fields || [], manual_origins: state.manual_origins || {},
      rating_intent: intent, context: state.context || '',
      condition_intervals: serializeIntervals(state.condition_intervals),
      condition_hourly: state.condition_hourly || [],
      tide_events: serializeTides(state.tide_events,state._timezone || 'Asia/Seoul'),
      ...tideCycle(state.tide_cycle_label, state.tide_convention || ''),
    }
}
export function saveConditions(id, state, intent) {
  return execute(async () => {
    const { client } = await authenticatedClient()
    return mutationRow(await result(client.from('surf_session_conditions').upsert({
      ...conditionPayload(state,intent), session_id:id,
    }, { onConflict: 'session_id' }).select().single()),{session_id:id},'session_id')
  })
}
