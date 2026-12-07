import { coordinates } from './marineApi.js'
import { validTimezone, spotTimezone } from '../lib/timezones.js'
import { searchPlaces } from './placeSearch.js'
const cache=new Map()
export async function resolveTimezone(spot,{fetcher=fetch}={}) {
  if(spotTimezone(spot))return spotTimezone(spot)
  const point=coordinates(spot),key=JSON.stringify(point)
  if(cache.has(key))return cache.get(key)
  const promise=(async()=>{
    const url=new URL('https://api.open-meteo.com/v1/forecast')
    for(const [k,v]of Object.entries({...point,timezone:'auto',forecast_days:1,current:'temperature_2m'}))url.searchParams.set(k,String(v))
    const r=await fetcher(url.toString(),{signal:AbortSignal.timeout(12000)})
    if(!r.ok)throw new Error('위치의 시간대를 확인하지 못했습니다. 다시 시도해 주세요.')
    const data=await r.json()
    if(!validTimezone(data.timezone))throw new Error('유효한 현지 시간대를 확인하지 못했습니다.')
    return data.timezone
  })().catch(e=>{cache.delete(key);throw e})
  cache.set(key,promise);if(cache.size>100)cache.delete(cache.keys().next().value)
  return promise
}
export async function resolvePin(point,name) {
  let metadata={}
  try {metadata=(await searchPlaces('','geoapify',point))[0] || {}}catch{/* A missing geocoder does not prevent explicit pin selection. */}
  // Reverse-geocoded place coordinates are approximate. Keep the exact chosen pin.
  const timezone=await resolveTimezone(point)
  return {id:'manual:'+point.latitude+','+point.longitude,external:true,name,region:metadata.region || null,country:metadata.country || null,country_code:metadata.country_code || null,country_name:metadata.country_name || null,...point,timezone,search_provider:'manual',external_place_id:null}
}
