const formatters=new Map()
export function localParts(time,timezone) {
  if(!formatters.has(timezone)) formatters.set(timezone,new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}))
  const parts=Object.fromEntries(formatters.get(timezone).formatToParts(new Date(time)).map(p=>[p.type,p.value]))
  return {date:parts.year+'-'+parts.month+'-'+parts.day,time:parts.hour+':'+parts.minute}
}
export function forecastDays(now,timezone) {
  const today=localParts(now,timezone).date
  return Array.from({length:7},(_,i)=>new Date(Date.parse(today+'T12:00:00Z')+i*86400000).toISOString().slice(0,10))
}
export function upcomingSlots(hourly,timezone,now) {
  const days=new Set(forecastDays(now,timezone))
  return hourly.flatMap(row=>{
    const time=Date.parse(row.sampled_at)
    if(!Number.isFinite(time) || time<now) return []
    const local=localParts(time,timezone)
    return days.has(local.date) && local.time.endsWith(':00') && Number(local.time.slice(0,2))%3===0 ? [{...row,...local}] : []
  }).sort((a,b)=>Date.parse(a.sampled_at)-Date.parse(b.sampled_at))
}
export function forecastClock(row,rows) {
  return rows.some(other=>other.sampled_at!==row.sampled_at && other.time===row.time)
    ? row.time+' ('+row.sampled_at.slice(11,16)+' UTC)' : row.time
}
