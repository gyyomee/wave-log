import {withAbortSignal} from '../lib/abortableFetch.js'
import { fetchMarine, coordinates, requestFor } from './marineApi.js'
import { conditionFields, contextKey } from '../journal/conditionModel.js'
import { apiWind } from '../lib/windUnits.js'
import { localParts, spotTimezone, sameTimezone } from '../lib/timezones.js'

export function representative(rows, start, end) {
  const a = Date.parse(start), b = Date.parse(end), midpoint = (a + b) / 2
  return rows.filter(r => Date.parse(r.sampled_at) >= a && Date.parse(r.sampled_at) < b)
    .sort((x,y) => Math.abs(Date.parse(x.sampled_at) - midpoint) - Math.abs(Date.parse(y.sampled_at) - midpoint) || Date.parse(x.sampled_at) - Date.parse(y.sampled_at))[0] || null
}
export function weatherEndpoint(start, now = Date.now()) {
  return Date.parse(start) < now - 90 * 86400000
    ? { url: 'https://archive-api.open-meteo.com/v1/archive', model: 'era5', type: 'historical_model' }
    : { url: 'https://api.open-meteo.com/v1/forecast', model: null, type: Date.parse(start) < now ? 'archived_forecast' : 'forecast' }
}
async function json(url, fetcher, ownerSignal) {
  return withAbortSignal(ownerSignal,AbortSignal.timeout(20000),async signal=>{
  const r = await fetcher(url, { signal })
  if (!r.ok) throw new Error('API 요청 실패 (' + r.status + ')')
  const body = await r.json()
  if (body.error || !Array.isArray(body.hourly?.time)) throw new Error('API 데이터 없음')
  return body
  })
}
export { json as fetchConditionJson }
export function parseConditions(body, mappings) {
  return body.hourly.time.flatMap((seconds, i) => {
    if (typeof seconds !== 'number' || !Number.isFinite(seconds)) return []
    const row = { sampled_at: new Date(seconds * 1000).toISOString() }
    for (const [api, field] of Object.entries(mappings)) {
      const value = body.hourly[api]?.[i], spec = conditionFields[field]
      if(field==='wind_speed') {
        const result=apiWind(value,{unit:body.hourly_units?.[api] || 'unknown'})
        if(result.unit==='unknown') throw new Error('풍속 API 단위 확인 불가')
        row[field]=result.value
        row.wind_speed_source_value=value ?? null
        row.wind_speed_source_unit=body.hourly_units?.[api] || null
        continue
      }
      if (value != null && body.hourly_units?.[api] !== spec.unit) throw new Error('API 단위 불일치')
      row[field] = typeof value === 'number' && Number.isFinite(value) && value >= spec.min && value <= spec.max ? value : null
    }
    return Object.keys(mappings).some(k => row[mappings[k]] !== null) ? [row] : []
  })
}
const cache = new Map()
export function fetchConditionSnapshot(session, spot, { fetcher = fetch, now = Date.now(), savedMarine = [] } = {}) {
  const key = contextKey(spot, session.started_at, session.ended_at)
  if (!key) return Promise.resolve({ values: {}, errors: ['위치와 시작·종료 시각을 확인해 주세요.'] })
  const cacheKey=JSON.stringify([key,spotTimezone(spot)])
  const hit = cache.get(cacheKey)
  if (hit && hit.expires > now) return hit.task
  const task = (async () => {
    const point = coordinates(spot)
    const start = Date.parse(session.started_at), end = Date.parse(session.ended_at)
    if (end - start > 32 * 86400000) throw new Error('조건 조회 범위가 너무 깁니다.')
    const timezone=spotTimezone(spot)
    const first = timezone?start:Math.ceil(start / 3600000) * 3600000, last = timezone?end-1:Math.ceil(end / 3600000) * 3600000 - 3600000
    if (first > last) return { values: Object.fromEntries(Object.keys(conditionFields).map(k => [k, { value: null, context: key }])), errors: ['세션 구간 내 시간별 데이터 없음'] }
    const dates = { latitude: point.latitude, longitude: point.longitude, start_date: timezone?localParts(first,timezone).date:new Date(first).toISOString().slice(0,10), end_date: timezone?localParts(last,timezone).date:new Date(last).toISOString().slice(0,10), timezone: timezone || 'GMT', timeformat: 'unixtime' }
    const weather = weatherEndpoint(session.started_at, now)
    function url(base, params) {
      const u = new URL(base)
      for (const [k,v] of Object.entries(params)) u.searchParams.set(k, String(v))
      return u.toString()
    }
    const available = savedMarine.filter(s => Number(s.requested_latitude) === point.latitude && Number(s.requested_longitude) === point.longitude && Date.parse(s.session_started_at) === start && Date.parse(s.session_ended_at) === end)
    const waveFields = ['wave_height','wave_period','swell_height','swell_period','swell_direction']
    const raw = {}
    async function rawJson(name, requestUrl) {
      const body = await json(requestUrl, fetcher)
      if(timezone && !sameTimezone(body.timezone,timezone))throw new Error('API 시간대가 스팟과 다릅니다.')
      if(name==='weather' && !['kn','kts'].includes(body.hourly_units?.wind_speed_10m)) throw new Error('풍속 API 응답 단위가 요청한 knots와 다릅니다.')
      raw[name] = body
      return body
    }
    const groups = [
      { fields: waveFields, source: 'marine', model: 'meteofrance_wave', type: start < now ? 'archived_forecast' : 'forecast', run: async () => {
        if (available.length) return available
        if (!requestFor(session, spot, now)) return []
        return fetchMarine(session, spot, { fetcher: async (...args) => {
          const response = await fetcher(...args)
          return { ok: response.ok, status: response.status, json: async () => {
            const body = await response.json()
            raw.wave = body
            return body
          } }
        }, now })
      } },
      { fields: ['water_temperature'], source: 'marine', model: 'best_match SST', type: start < now ? 'archived_forecast' : 'forecast', run: async () => {
        if (first < Date.parse('2022-01-01T00:00:00Z') || last > now + 9 * 86400000) return []
        return parseConditions(await rawJson('sst', url('https://marine-api.open-meteo.com/v1/marine', { ...dates, hourly: 'sea_surface_temperature', cell_selection: 'sea' })), { sea_surface_temperature: 'water_temperature' })
      } },
      { fields: ['wind_speed','wind_direction','air_temperature'], source: 'weather', model: weather.model || 'best_match', type: weather.type, run: async () => parseConditions(await rawJson('weather', url(weather.url, { ...dates, hourly: 'wind_speed_10m,wind_direction_10m,temperature_2m', wind_speed_unit: 'kn', ...(weather.model ? { models: weather.model } : {}) })), { wind_speed_10m: 'wind_speed', wind_direction_10m: 'wind_direction', temperature_2m: 'air_temperature' }) },
    ]
    const responses = await Promise.allSettled(groups.map(g => g.run()))
    const values = {}, errors = [], hourly = [], unavailable = []
    responses.forEach((r,i) => {
      const g = groups[i]
      const row = r.status === 'fulfilled' ? representative(r.value.filter(sample => g.fields.some(field => sample[field] != null)), session.started_at, session.ended_at) : null
      if (r.status === 'rejected') { errors.push(['파도','수온','날씨'][i]+(/단위/.test(r.reason?.message || '') ? ' 정보의 단위를 확인하지 못했습니다. 다시 조회해 주세요.' : ' 정보를 불러오지 못했습니다. 다시 조회해 주세요.')); return }
      if(!r.value.length)unavailable.push(['파도','수온','날씨'][i])
      const windMetadata=g.source==='weather' ? {wind_speed_unit:'m/s',response_unit:raw.weather.hourly_units.wind_speed_10m,requested_wind_speed_unit:'kn'} : {}
      hourly.push({ fields: g.fields, rows: r.value, raw_response: raw[['wave','sst','weather'][i]] || null, metadata: { ...windMetadata,provider: 'open-meteo', source: g.source, model: g.model, source_type: g.type, fetched_at: new Date(now).toISOString(), context: key } })
      for (const field of g.fields) values[field] = { ...(field==='wind_speed' ? {...windMetadata,unit:'m/s',source_value:row?.wind_speed_source_value ?? null,source_unit:row?.wind_speed_source_unit ?? null} : {}),value: row?.[field] ?? null, sampled_at: row?.sampled_at ?? null, provider: 'open-meteo', source: g.source, model: g.model, source_type: g.type, fetched_at: row?.fetched_at || new Date(now).toISOString(), context: key }
    })
    if (errors.length) cache.delete(cacheKey)
    return { values, errors, hourly, unavailable }
  })().catch(e => { cache.delete(cacheKey); throw e })
  if (cache.size > 30) cache.delete(cache.keys().next().value)
  cache.set(cacheKey, { task, expires: now + 5 * 60000 })
  return task
}
