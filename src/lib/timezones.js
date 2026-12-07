import { Temporal } from '@js-temporal/polyfill'
export function validTimezone(value) {
  if(typeof value!=='string' || value!=='UTC' && !/^[A-Za-z_]+\/[A-Za-z_+\-/0-9]+$/.test(value)) return false
  try {Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(value);return true} catch {return false}
}
export function koreanSpot(spot) {
  const country=String(spot?.country || '').trim().toUpperCase()
  const code=String(spot?.country_code || '').trim().toUpperCase()
  const labels=['KR','KOR','SOUTH KOREA','REPUBLIC OF KOREA','대한민국','한국']
  return !!(country || code) && (!country || labels.includes(country)) && (!code || code==='KR')
    && (spot?.timezone==null || spot.timezone==='Asia/Seoul')
}
export function sameTimezone(a,b) {
  if(!validTimezone(a) || !validTimezone(b))return false
  return new Intl.DateTimeFormat('en',{timeZone:a}).resolvedOptions().timeZone===new Intl.DateTimeFormat('en',{timeZone:b}).resolvedOptions().timeZone
}
export const spotTimezone=spot=>validTimezone(spot?.timezone) ? spot.timezone : koreanSpot(spot) ? 'Asia/Seoul' : null
// A mutable spot timezone must not reinterpret an untagged historical session.
export const sessionTimezone=session=>validTimezone(session?.session_timezone) ? session.session_timezone : koreanSpot(session?.spot) ? 'Asia/Seoul' : null
export function localParts(value,timezone) {
  const z=Temporal.Instant.from(new Date(value).toISOString()).toZonedDateTimeISO(timezone)
  return {date:z.toPlainDate().toString(),time:String(z.hour).padStart(2,'0')+':'+String(z.minute).padStart(2,'0')}
}
export function sessionParts(session,end=false) {
  const timezone=sessionTimezone(session)
  try {return {...localParts(end?session.ended_at:session.started_at,timezone || 'UTC'),timezone,unknown:!timezone}} catch {return {date:'',time:'',timezone,unknown:true}}
}
export function calendarDate(session) {return sessionTimezone(session) ? sessionParts(session).date : null}
export function localInstant(date,time,timezone) {
  if(!validTimezone(timezone)) throw new Error('스팟의 시간대를 먼저 확인해 주세요.')
  try {return Temporal.PlainDateTime.from(date+'T'+time,{overflow:'reject'}).toZonedDateTime(timezone,{disambiguation:'reject'}).toInstant().toString({fractionalSecondDigits:3})}
  catch {throw new Error('존재하지 않거나 두 번 겹치는 현지 시각입니다. 서머타임 전환 시각을 피해 선택해 주세요.')}
}
export function nextDate(date,days=1) {return Temporal.PlainDate.from(date).add({days}).toString()}
export function clockBoundaries(start,end,timezone) {
  if(!validTimezone(timezone)) return []
  try {
    const a=Temporal.Instant.from(start).toZonedDateTimeISO(timezone).toPlainDateTime(),b=Temporal.Instant.from(end).toZonedDateTimeISO(timezone).toPlainDateTime()
    const floor=p=>p.with({hour:Math.floor(p.hour/3)*3,minute:0,second:0,millisecond:0,microsecond:0,nanosecond:0})
    const first=floor(a),previous=floor(b),last=previous.until(b).total('minutes')<=90 ? previous : previous.add({hours:3}),result=[]
    for(let p=first;Temporal.PlainDateTime.compare(p,last)<=0;p=p.add({hours:3})) {
      for(const disambiguation of ['earlier','later']) {
        const z=p.toZonedDateTime(timezone,{disambiguation})
        if(!z.toPlainDateTime().equals(p)) continue
        const iso=z.toInstant().toString()
        if(!result.includes(iso)) result.push(iso)
      }
    }
    return result.sort((x,y)=>Date.parse(x)-Date.parse(y))
  } catch {return []}
}
