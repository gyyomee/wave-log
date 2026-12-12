import { coordinates } from '../services/marineApi.js'
import { recordedSpots } from '../journal/recordedSpots.js'

// Only journal-owned locations; a future favorites source can supply this same shape.
export function journalLocations(sessions,spots,userId) {
  if(!userId) return []
  const owned=spots.filter(s=>s.user_id===userId)
  const byId=new Map(owned.map(s=>[s.id,s]))
  for(const session of sessions) {
    if(session.user_id===userId && session.spot?.user_id===userId && session.spot.id===session.spot_id && !byId.has(session.spot_id))byId.set(session.spot_id,session.spot)
  }
  return recordedSpots([...byId.values()],sessions,userId).map(spot=>{
    let point=null
    try {point=coordinates(spot)} catch { /* Missing coordinates remain visible, not guessed. */ }
    return {...spot,...point,key:'spot:'+spot.id,spotIds:[spot.id],available:!!point}
  }).sort((a,b)=>a.name.localeCompare(b.name,'ko') || a.key.localeCompare(b.key))
}
