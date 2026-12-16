import { useEffect, useRef, useState } from 'react'
import { getConditions } from '../services/sessionConditions'
import { listMarine } from '../services/marineSamples'
import { fetchConditionSnapshot } from '../services/conditionApi'
import { contextKey, initialIntent, mergePrefill } from './conditionModel'
import { ratings } from './dates'
import { forecastRange, forecastRequest, forecastState } from './forecast'
import { sessionValues } from './conditionPersistence'

const service={getConditions,listMarine,fetchConditionSnapshot}
export function useConditions(session, spot, start, end, timezone='Asia/Seoul',draft,api=service,offline=false) {
  const [state, setState] = useState({ api_values: {}, manual_fields: [], wetsuit: '' })
  const [intent, setIntent] = useState(() => initialIntent(session, Object.keys(ratings)))
  const [ready, setReady] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [message, setMessage] = useState('')
  const [loading, setLoading] = useState(false)
  const [originalWetsuit,setOriginalWetsuit]=useState(null)
  const [retry, setRetry] = useState(0)
  const [loadRetry, setLoadRetry] = useState(0)
  const marine = useRef([])
  const ctx = contextKey(spot, start, end)
  const ranges = forecastRange(start, end,timezone)
  const request = forecastRequest(start,end,spot,timezone)
  const rangeKey = ranges.map(r => r.id).join(',')
  useEffect(() => {
    let active = true
    setLoadError(''); setReady(false)
    async function load() {
      try {
        const saved = session ? (Object.hasOwn(session,'conditions') && Number.isInteger(session.revision)
          ? session.conditions : await api.getConditions(session.id)) : null
        if (!active) return
        if (saved) {
          setState(draft?.state??saved)
          setOriginalWetsuit(draft?.originalWetsuit??saved.wetsuit)
          setIntent(draft?.intent??{ ...initialIntent(session, Object.keys(ratings)), ...saved.rating_intent })
        }
        else if(draft){setState(draft.state);setIntent(draft.intent);setOriginalWetsuit(draft.originalWetsuit)}
        if (session) {
          try { marine.current = await api.listMarine(session.id) } catch { /* Prefill can fetch without stored samples. */ }
        }
        if (active) setReady(true)
      } catch(e) { if (active) setLoadError('기존 환경값을 불러오지 못했습니다. 연결을 확인한 뒤 다시 불러와 주세요.') }
    }
    load()
    return () => { active = false }
  }, [session?.id, loadRetry,api])
  useEffect(() => {
    if (ready) setState(old => forecastState(old, ranges, ctx))
  }, [rangeKey, ready, ctx])
  useEffect(() => {
    if (offline || !ready || !ctx || !request) { setLoading(false); setMessage(''); return }
    let active = true
    setLoading(true); setMessage('')
    const timer = setTimeout(async () => {
      try {
        const response = await api.fetchConditionSnapshot({ id: session?.id || 'draft', started_at: request.started_at, ended_at: request.ended_at }, {...spot,timezone}, { savedMarine: marine.current })
        if (!active) return
        const hourly = response.hourly || []
        setState(old => {
          const next = forecastState({ ...old, condition_hourly: [...(old.condition_hourly || []), ...hourly] }, ranges, ctx)
          return mergePrefill(next, sessionValues(hourly,start,end), ctx)
        })
        setMessage(response.errors.length ? response.errors.join(' ') : response.unavailable?.length ? response.unavailable.join('·')+' 정보가 제공되지 않는 시간입니다. 직접 입력할 수 있습니다.' : Object.values(response.values).some(v => v.value !== null) ? '' : '해당 시간에 제공되는 환경 정보가 없습니다. 직접 입력할 수 있습니다.')
      } catch(e) { if (active) setMessage('환경 정보를 불러오지 못했습니다. 연결을 확인한 뒤 다시 조회해 주세요.') }
      finally { if (active) setLoading(false) }
    }, 600)
    return () => { active = false; clearTimeout(timer) }
  }, [ctx, ready, retry, timezone,api,offline])
  return { state: forecastState(state,ranges,ctx), setState, ranges, start, end, timezone, intent, setIntent, ready, loadError, message, loading, originalWetsuit, ctx, retry: () => setRetry(n => n+1), reload: () => setLoadRetry(n => n+1) }
}
