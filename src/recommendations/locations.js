import { coordinates } from '../services/marineApi.js'
import { nameKey } from '../journal/suggestions.js'

// Only journal-owned locations; a future favorites source can supply this same shape.
export function journalLocations(sessions,spots,userId) {
  if(!userId) return []
  const owned=spots.filter(s=>s.user_id===userId)
  const byId=new Map(owned.map(s=>[s.id,s])), groups=new Map()
  for(const session of sessions) {
    if(session.user_id!==userId) continue
    const spot=byId.get(session.spot_id) || (session.spot?.user_id===userId ? session.spot : null)
    if(!spot) continue
    let point=null
    try {point=coordinates(spot)} catch { /* Missing coordinates remain visible, not guessed. */ }
    const key=point ? JSON.stringify([nameKey(spot.name),point.latitude,point.longitude]) : 'spot:'+spot.id
    if(!groups.has(key)) groups.set(key,{...spot,...point,key,spotIds:[],available:!!point})
    const group=groups.get(key)
    if(!group.spotIds.includes(spot.id)) group.spotIds.push(spot.id)
  }
  return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'ko') || a.key.localeCompare(b.key))
}
