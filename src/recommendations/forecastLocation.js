import {coordinates} from '../services/marineApi.js'
import {spotTimezone} from '../lib/timezones.js'

export function transientLocation(spot) {
  const point=coordinates(spot)
  const timezone=spotTimezone(spot)
  return {...point,timezone,name:spot.name,region:spot.region,country_name:spot.country_name,
    search_provider:spot.search_provider,key:JSON.stringify(['search',point,timezone]),spotIds:[],available:true}
}

// Forecast requests already resolve the local zone; no separate weather call is needed for a pin.
export async function forecastPin(point,name) {
  const exact=coordinates(point)
  return {...exact,id:JSON.stringify(['pin',exact]),name,external:true,search_provider:'manual'}
}
