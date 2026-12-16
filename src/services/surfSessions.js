import { authenticatedClient, execute, pickFields, result, timestamp, DataAccessError, mutationRow } from './dataAccess.js'

const fields = ['spot_id', 'started_at', 'ended_at', 'session_timezone', 'board_name', 'board_length_ft', 'overall_rating', 'wave_rating', 'performance_rating', 'crowd_level', 'notes']
const withSpot = '*, spot:surf_spots!surf_sessions_owned_spot_fkey(*)'
const savedConditions = 'conditions:surf_session_conditions(wave_height,wave_period,swell_direction,wind_speed,wind_direction,water_temperature,air_temperature,manual_fields,manual_origins,api_values,condition_intervals,condition_hourly,rating_intent,context,wetsuit,tide_cycle_label,tide_convention,tide_events)'

function values(input) {
  const record = pickFields(input, fields)
  for (const key of ['started_at', 'ended_at']) {
    if (key in record) record[key] = timestamp(record[key])
  }
  return record
}

export function listSessions({ from, to, includeSpot = true, includeConditions = false, limit = 100, offset = 0 } = {}) {
  return execute(async () => {
    const start = from === undefined ? null : timestamp(from)
    const end = to === undefined ? null : timestamp(to)
    if (start && end && start >= end) throw new DataAccessError('from must precede to.', 'INVALID_INPUT')
    if (!Number.isInteger(limit) || limit < 1 || limit > 1000 || !Number.isInteger(offset) || offset < 0) {
      throw new DataAccessError('Invalid pagination.', 'INVALID_INPUT')
    }
    const { client, userId } = await authenticatedClient()
    const selection = (includeSpot ? withSpot : '*') + (includeConditions ? ', '+savedConditions : '')
    let query = client.from('surf_sessions').select(selection)
      .eq('user_id', userId).order('started_at', { ascending: false }).order('id', { ascending: false })
    if (start) query = query.gte('started_at', start)
    if (end) query = query.lt('started_at', end)
    return result(query.range(offset, offset + limit - 1))
  })
}

export function getSession(id, { includeSpot = true } = {}) {
  return execute(async () => {
    const { client, userId } = await authenticatedClient()
    return result(client.from('surf_sessions').select(includeSpot ? withSpot : '*').eq('id', id).eq('user_id', userId).single())
  })
}

export function createSession(input) {
  return execute(async () => {
    const record = values(input)
    const { client, userId } = await authenticatedClient()
    return mutationRow(await result(client.from('surf_sessions').insert({ ...record, user_id: userId }).select(withSpot).single()),{user_id:userId})
  })
}

export function updateSession(id, input) {
  return execute(async () => {
    const record = values(input)
    const { client, userId } = await authenticatedClient()
    return mutationRow(await result(client.from('surf_sessions').update(record).eq('id', id).eq('user_id', userId).select(withSpot).single()),{id,user_id:userId})
  })
}

export function deleteSession(id,expectedOwner,revision) {
  return execute(async()=>{
    if(!Number.isInteger(revision) || revision<1)throw new DataAccessError('Reload before deleting.','PWL07')
    const {client,userId,token}=await authenticatedClient({pin:true})
    if(expectedOwner!==userId)throw new DataAccessError('Account changed.','AUTH_CHANGED')
    const row=mutationRow(await result(client.rpc('delete_surf_journal',{p_id:id,p_revision:revision})
      .setHeader('Authorization','Bearer '+token)),{id})
    if(!['deleted','absent'].includes(row.outcome))throw new DataAccessError('Delete not confirmed.','MUTATION_UNCONFIRMED')
    return row
  })
}

export function getJournalSnapshot(id,owner) {
  return execute(async()=>{
    const {client,userId,token}=await authenticatedClient({pin:true})
    if(owner!==userId)throw new DataAccessError('Account changed.','AUTH_CHANGED')
    return mutationRow(await result(client.from('surf_sessions').select(withSpot+', conditions:surf_session_conditions(*)')
      .eq('id',id).eq('user_id',owner).single().setHeader('Authorization','Bearer '+token)),{id,user_id:owner})
  })
}
