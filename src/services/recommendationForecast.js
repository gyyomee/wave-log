import { coordinates } from './marineApi.js'
import { parseConditions, fetchConditionJson } from './conditionApi.js'
import { conditionFields } from '../journal/conditionModel.js'
import { localParts, forecastDays } from '../recommendations/time.js'
import { spotTimezone, sameTimezone } from '../lib/timezones.js'

export const forecastMappings={
  marine:{wave_height:'wave_height',wave_period:'wave_period',swell_wave_direction:'swell_direction',sea_surface_temperature:'water_temperature'},
  weather:{wind_speed_10m:'wind_speed',wind_direction_10m:'wind_direction',temperature_2m:'air_temperature'},
}
export function parseForecast(body,kind,now) {
  const mapping=forecastMappings[kind],times=body?.hourly?.time
  if(!mapping || !Array.isArray(times) || !times.length || times.length>250 || body.hourly_units?.time!=='unixtime') throw new Error('예보 시각을 확인할 수 없습니다.')
  try {localParts(now,body.timezone)} catch {throw new Error('스팟의 현지 시간대를 확인할 수 없습니다.')}
  if(typeof body.timezone!=='string' || !body.timezone) throw new Error('스팟의 현지 시간대가 없습니다.')
  let previous=-Infinity
  for(const seconds of times) {
    const time=seconds*1000
    if(!Number.isSafeInteger(seconds) || seconds%60!==0 || time<now-2*86400000 || time>now+9*86400000 || time<=previous || (previous!==-Infinity && (time-previous)%3600000!==0)) throw new Error('예보 시각이 올바르지 않습니다.')
    previous=time
  }
  for(const [api,field] of Object.entries(mapping)) {
    const values=body.hourly[api]
    if(values==null) continue
    if(!Array.isArray(values) || values.length!==times.length) throw new Error('예보 항목의 시간 수가 맞지 않습니다.')
    if(values.some(v=>v!=null && (typeof v!=='number' || !Number.isFinite(v)))) throw new Error('예보 값의 형식이 올바르지 않습니다.')
    if(values.some(v=>v!=null)) {
      const unit=body.hourly_units?.[api],expected=field==='wind_speed' ? 'kn' : conditionFields[field].unit
      if(unit!==expected) throw new Error('예보 단위를 확인할 수 없습니다.')
    }
  }
  // Shared parser normalizes knots to canonical m/s. Keep the raw response unchanged.
  const parsed=parseConditions(body,mapping),byTime=new Map(parsed.map(r=>[r.sampled_at,r]))
  const hourly=times.map(t=>{
    const sampled_at=new Date(t*1000).toISOString()
    return {sampled_at,...Object.fromEntries(Object.values(mapping).map(field=>[field,null])),...byTime.get(sampled_at)}
  })
  return {timezone:body.timezone,hourly,raw:body}
}
export async function requestForecast(spot,{fetcher=fetch,now=Date.now(),signal}={}) {
  const point=coordinates(spot),errors=[],sources={}
  const responses=await Promise.allSettled(Object.keys(forecastMappings).map(async kind=>{
    const url=new URL(kind==='marine' ? 'https://marine-api.open-meteo.com/v1/marine' : 'https://api.open-meteo.com/v1/forecast')
    const params={...point,hourly:Object.keys(forecastMappings[kind]).join(','),forecast_days:7,timezone:'auto',timeformat:'unixtime',...(kind==='marine' ? {cell_selection:'sea',length_unit:'metric'} : {wind_speed_unit:'kn',temperature_unit:'celsius'})}
    for(const [key,value] of Object.entries(params)) url.searchParams.set(key,String(value))
    return parseForecast(await fetchConditionJson(url.toString(),fetcher,signal),kind,now)
  }))
  const kinds=Object.keys(forecastMappings)
  responses.forEach((r,i)=>{if(r.status==='fulfilled') sources[kinds[i]]=r.value;else errors.push((kinds[i]==='marine' ? '파도' : '날씨')+(/단위/.test(r.reason?.message || '')?' 예보의 단위를 확인하지 못했습니다. 다시 조회해 주세요.':' 예보를 불러오지 못했습니다. 다시 조회해 주세요.'))})
  const timezone=sources.marine?.timezone || sources.weather?.timezone
  if(!timezone) throw new Error(errors.join(' '))
  if(spotTimezone(spot) && !sameTimezone(timezone,spotTimezone(spot)))throw new Error('예보의 시간대가 저장된 스팟과 다릅니다. 위치 정보를 확인해 주세요.')
  if(sources.weather && !sameTimezone(sources.weather.timezone,timezone)) {delete sources.weather;errors.push('날씨 예보의 현지 시간대가 일치하지 않습니다.')}
  const rows=new Map()
  for(const source of Object.values(sources)) for(const row of source.hourly) rows.set(row.sampled_at,{...rows.get(row.sampled_at),...row})
  return {timezone,hourly:[...rows.values()].sort((a,b)=>a.sampled_at.localeCompare(b.sampled_at)),sources,errors,fetchedAt:new Date(now).toISOString()}
}

// One client belongs to one mounted authenticated account. No personal data is cached.
export function createForecastClient(userId,{fetcher=fetch,clock=Date.now,ttl=3600000,cooldown=60000,errorTtl=300000}={}) {
  const cache=new Map(),queue=[]
  const controller=new AbortController()
  let running=0,closed=false
  function pump() {
    while(!closed && running<2 && queue.length) {
      const {run,resolve,reject}=queue.shift();running++
      run().then(resolve,reject).finally(()=>{running--;pump()})
    }
  }
  function schedule(run) {return new Promise((resolve,reject)=>{queue.push({run,resolve,reject});pump()})}
  function load(spot,{force=false}={}) {
    if(closed || !userId || spot.user_id!==userId) return Promise.reject(new Error('본인의 스팟만 조회할 수 있습니다.'))
    let point
    try {point=coordinates(spot)} catch {return Promise.reject(new Error('저장된 위치가 없어 예보를 불러올 수 없습니다.'))}
    const key=JSON.stringify([point,spotTimezone(spot)]),now=clock(),hit=cache.get(key)
    if(hit?.pending) return hit.pending
    const sameDay=hit?.data && forecastDays(now,hit.data.timezone)[0]===forecastDays(hit.started,hit.data.timezone)[0]
    if(hit && (now-hit.started<cooldown || !force && (hit.error ? now-hit.started<errorTtl : sameDay && now-hit.started<(hit.data?.errors?.length ? errorTtl : ttl)))) return hit.error ? Promise.reject(hit.error) : Promise.resolve(hit.data)
    const entry={started:now}
    entry.pending=schedule(()=>requestForecast(spot,{fetcher,signal:controller.signal,now:clock()})).then(data=>{entry.data=data;entry.started=clock();return data},error=>{entry.error=error;throw error}).finally(()=>{
      delete entry.pending
      if(cache.size>50) for(const [k,v] of cache) {if(k!==key && !v.pending && clock()-v.started>=ttl){cache.delete(k)}}
    })
    cache.set(key,entry)
    return entry.pending
  }
  function clear() {closed=true;controller.abort();cache.clear();for(const item of queue.splice(0)) item.reject(new Error('예보 조회가 종료되었습니다.'))}
  return {load,clear}
}
