import { coordinates } from './marineApi.js'
import { fetchConditionJson } from './conditionApi.js'
import { forecastDays } from '../recommendations/time.js'
import { spotTimezone, sameTimezone, validTimezone } from '../lib/timezones.js'
import {cacheContext,readContext} from '../offline/store.js'

export const forecastMappings={
  marine:{wave_height:'wave_height',wave_period:'wave_period',swell_wave_direction:'swell_direction',sea_surface_temperature:'water_temperature',
    swell_wave_height:'swell_height',swell_wave_period:'swell_period',wind_wave_height:'wind_wave_height',
    secondary_swell_wave_height:'secondary_swell_height',secondary_swell_wave_period:'secondary_swell_period',secondary_swell_wave_direction:'secondary_swell_direction'},
  weather:{wind_speed_10m:'wind_speed_kn',wind_direction_10m:'wind_direction',temperature_2m:'air_temperature',wind_gusts_10m:'wind_gust_kn'},
}
const coreFields={marine:['wave_height','wave_period'],weather:['wind_speed_kn']}
const unitFor=field=>field.endsWith('_kn')?'kn':field.endsWith('height')?'m':field.endsWith('period')?'s':field.endsWith('direction')?'°':'°C'
const rangeFor=field=>field.endsWith('_kn')?[0,300]:field.endsWith('height')?[0,40]:field.endsWith('period')?[0,60]:field.endsWith('direction')?[0,360]:[-100,65]
export function parseForecast(body,kind,now) {
  const mapping=forecastMappings[kind],times=body?.hourly?.time
  if(!mapping || !Array.isArray(times) || !times.length || times.length>250 || body.hourly_units?.time!=='unixtime') throw new Error('예보 시각을 확인할 수 없습니다.')
  if(!validTimezone(body.timezone)) throw new Error('스팟의 현지 시간대를 확인할 수 없습니다.')
  let previous=-Infinity
  for(const seconds of times) {
    const time=seconds*1000
    if(!Number.isSafeInteger(seconds) || seconds%60!==0 || time<now-2*86400000 || time>now+9*86400000 || time<=previous || (previous!==-Infinity && (time-previous)%3600000!==0)) throw new Error('예보 시각이 올바르지 않습니다.')
    previous=time
  }
  const fields=Object.entries(mapping).map(([api,field])=>{
    const values=body.hourly[api],required=coreFields[kind].includes(field)
    const malformed=values!=null && (!Array.isArray(values) || values.length!==times.length)
    const wrongUnit=!malformed && values?.some(v=>v!=null) && body.hourly_units?.[api]!==unitFor(field)
    if(required && malformed)throw new Error('예보 항목의 시간 수가 맞지 않습니다.')
    if(required && wrongUnit)throw new Error('예보 단위를 확인할 수 없습니다.')
    if(required && values?.some(v=>v!=null && (typeof v!=='number'||!Number.isFinite(v))))throw new Error('예보 값의 형식이 올바르지 않습니다.')
    return {field,values,state:malformed||wrongUnit?'invalid':values==null?'unavailable':null,range:rangeFor(field)}
  })
  const hourly=times.map((time,i)=>{
    const row={sampled_at:new Date(time*1000).toISOString(),fieldStatus:{}}
    for(const {field,values,state,range:[min,max]} of fields){
      const value=values?.[i]
      const status=state || (value==null?'missing':Number.isFinite(value)&&value>=min&&value<=max?'available':'invalid')
      row[field]=status==='available'?value:null
      row.fieldStatus[field]=status
    }
    return row
  })
  return {timezone:body.timezone,hourly,raw:body}
}
export function gridDistance(point,grid) {
  if(!Number.isFinite(grid?.latitude)||!Number.isFinite(grid?.longitude))return null
  const rad=Math.PI/180
  const a=Math.sin((grid.latitude-point.latitude)*rad/2)**2+
    Math.cos(point.latitude*rad)*Math.cos(grid.latitude*rad)*Math.sin((grid.longitude-point.longitude)*rad/2)**2
  return 6371*2*Math.asin(Math.sqrt(Math.max(0,Math.min(1,a))))
}
export const maxMarineGridKm=25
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
  const marineGridKm=gridDistance(point,sources.marine?.raw)
  const distantMarine=marineGridKm!=null && marineGridKm>maxMarineGridKm
  if(distantMarine)errors.push('선택한 위치에서 해양 모델 격자가 너무 멉니다. 지도에서 해안 위치를 선택해 주세요.')
  for(const [kind,source] of Object.entries(sources)) {
    if(kind==='marine' && distantMarine)continue
    if(!source.hourly.some(row=>coreFields[kind].every(field=>row[field]!=null))) {
      errors.push((kind==='marine'?'파도':'바람')+' 예보가 제공되지 않는 위치 또는 기간입니다.')
    }
  }
  const rows=new Map()
  for(const [kind,source] of Object.entries(sources)) {
    if(kind==='marine' && distantMarine)continue
    for(const row of source.hourly) {
      const previous=rows.get(row.sampled_at)
      rows.set(row.sampled_at,{...previous,...row,fieldStatus:{...previous?.fieldStatus,...row.fieldStatus}})
    }
  }
  const hourly=[...rows.values()].sort((a,b)=>a.sampled_at.localeCompare(b.sampled_at))
  if(!errors.length && !hourly.some(row=>row.wave_height!=null && row.wave_period!=null && row.wind_speed_kn!=null)) {
    errors.push('파도와 바람 예보가 같은 시각에 제공되지 않아 함께 평가할 수 없습니다.')
  }
  return {timezone,point,marineGridKm,hourly,sources,errors,fetchedAt:new Date(now).toISOString()}
}

// One account per client. Offline storage includes the most recent location and forecast.
export function createForecastClient(userId,{fetcher=fetch,clock=Date.now,ttl=3600000,cooldown=60000,errorTtl=300000,persistent=false}={}) {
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
  function loadLocation(spot,force) {
    if(closed || !userId) return Promise.reject(new Error('로그인 상태를 확인해 주세요.'))
    let point
    try {point=coordinates(spot)} catch {return Promise.reject(new Error('올바른 위치를 선택해 주세요.'))}
    const key=JSON.stringify([point,spotTimezone(spot)]),now=clock(),hit=cache.get(key)
    async function cached(error) {
      const row=persistent?await readContext(userId,'forecast').catch(()=>null):null
      if(row?.value.key===key)return {...row.value.data,cachedOffline:true}
      throw error
    }
    if(persistent&&globalThis.navigator?.onLine===false)
      return cached(new Error('이 위치에 저장된 예보가 없습니다.'))
    if(hit?.pending) return hit.pending
    const sameDay=hit?.data && forecastDays(now,hit.data.timezone)[0]===forecastDays(hit.started,hit.data.timezone)[0]
    if(hit && (now-hit.started<cooldown || !force && (hit.error ? now-hit.started<errorTtl : sameDay && now-hit.started<(hit.data?.errors?.length ? errorTtl : ttl)))) return hit.error ? cached(hit.error) : Promise.resolve(hit.data)
    const entry={started:now}
    entry.pending=schedule(()=>requestForecast(spot,{fetcher,signal:controller.signal,now:clock()})).then(data=>{
      entry.data=data;entry.started=clock()
      if(persistent&&!closed)void cacheContext(userId,'forecast',{key,data:{...data,sources:undefined}}).catch(()=>{})
      return data
    },error=>{entry.error=error;return cached(error)}).finally(()=>{
      delete entry.pending
      if(cache.size>50) for(const [k,v] of cache) {if(cache.size<=50)break;if(k!==key && !v.pending)cache.delete(k)}
    })
    cache.set(key,entry)
    return entry.pending
  }
  function load(spot,{force=false}={}) {
    if(!userId || spot?.user_id!==userId)return Promise.reject(new Error('본인의 스팟만 조회할 수 있습니다.'))
    return loadLocation(spot,force)
  }
  function loadTransient(spot,{force=false}={}) {
    if(spot?.user_id!=null)return Promise.reject(new Error('검색 또는 지도에서 위치를 선택해 주세요.'))
    return loadLocation(spot,force)
  }
  function clear() {closed=true;controller.abort();cache.clear();for(const item of queue.splice(0)) item.reject(new Error('예보 조회가 종료되었습니다.'))}
  return {load,loadTransient,clear}
}
