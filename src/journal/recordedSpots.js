import {nameKey} from './suggestions.js'

export function recordedSpots(spots,sessions,userId) {
  if(!userId)return []
  const used=new Set(sessions.filter(s=>s.id && s.user_id===userId && s.spot_id).map(s=>s.spot_id))
  // Keep the existing spot order and identity; names are used only for display labels.
  const eligible=spots.filter(s=>s.user_id===userId && used.has(s.id))
  const counts=new Map()
  for(const spot of eligible)counts.set(nameKey(spot.name),(counts.get(nameKey(spot.name))||0)+1)
  const labeled=eligible.map(spot=>{
    const location=[spot.region,spot.country_name || spot.country || spot.country_code]
      .filter(value=>typeof value==='string' && value.trim()).map(value=>value.trim()).join(' · ')
    return {...spot,label:counts.get(nameKey(spot.name))>1 ? spot.name+' · '+(location || '위치 미등록') : spot.name}
  })
  return labeled.map(spot=>{
    const same=labeled.filter(other=>other.label===spot.label)
    if(same.length<2)return spot
    const short=spot.id.slice(0,8)
    const identifier=same.filter(other=>other.id.slice(0,8)===short).length>1?spot.id:short
    return {...spot,label:spot.label+' · ID '+identifier}
  })
}
export function recordedSpotSelection(selection,spots) {
  return spots.some(spot=>spot.id===selection)?selection:''
}
