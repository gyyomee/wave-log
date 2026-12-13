import { authenticatedClient, execute, result, DataAccessError } from './dataAccess.js'
import { fetchMarine } from './marineApi.js'
import { relevantMarine } from './relevantMarine.js'
import { forecastRequest } from '../journal/forecast.js'
import { sessionTimezone } from '../lib/timezones.js'

export function listMarine(sessionId) {
  return execute(async () => {
    const { client } = await authenticatedClient()
    return result(client.from('surf_session_marine_samples').select('*').eq('session_id', sessionId).order('sampled_at'))
  })
}
const pending = new Map()
export function retrieveMarine(session, spot, refresh = false) {
  const key = session.id
  if (pending.has(key)) return pending.get(key)
  const task = execute(async () => {
    const { client } = await authenticatedClient()
    const existing = relevantMarine(await listMarine(session.id),session,spot)
    if (existing.length && !refresh) return existing
    const timezone=sessionTimezone({...session,spot:session.spot || spot})
    const request=forecastRequest(session.started_at,session.ended_at,spot,timezone)
    const samples = request ? await fetchMarine({...session,started_at:request.started_at,ended_at:request.ended_at}, {...spot,timezone}) : []
    // A failed/empty refresh must never remove an existing snapshot.
    if (!samples.length) {
      if (refresh && existing.length) throw new Error('파도 데이터 없음: 기존 스냅샷을 유지했습니다.')
      return existing
    }
    if (refresh) {
      await result(client.rpc('replace_session_marine', { target_session: session.id, samples }))
    } else {
      await result(client.from('surf_session_marine_samples').upsert(samples, { onConflict: 'session_id,sampled_at', ignoreDuplicates: true }))
    }
    const saved=relevantMarine(await listMarine(session.id),session,spot)
    const byTime=new Map(saved.map(row=>[Date.parse(row.sampled_at),row]))
    const timeFields=new Set(['fetched_at','session_started_at','session_ended_at'])
    if(samples.some(sample=>{
      const row=byTime.get(Date.parse(sample.sampled_at))
      return !row || refresh && Object.entries(sample).some(([k,v])=>k!=='sampled_at' &&
        (timeFields.has(k)&&v!=null ? Date.parse(row[k])!==Date.parse(v) : row[k]!==v))
    }))throw new DataAccessError('Marine sample write not confirmed.','MUTATION_UNCONFIRMED')
    return saved
  }).finally(() => pending.delete(key))
  pending.set(key, task)
  return task
}
