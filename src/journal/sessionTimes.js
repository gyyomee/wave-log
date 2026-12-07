import { localParts, localInstant, nextDate, sessionTimezone, validTimezone } from '../lib/timezones.js'
import { parseTime } from './timePicker.js'
export function sessionTimes(date,start,end,session,timezone='Asia/Seoul') {
  const fail=error=>({error,started_at:'',ended_at:''})
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !parseTime(start) || !parseTime(end)) return fail('시작·종료 시간을 확인해 주세요.')
  if(session && !sessionTimezone(session)) return fail('기존 기록의 시간대가 확인되지 않았습니다. 원본 UTC 시각은 유지됩니다.')
  if(!validTimezone(timezone)) return fail('스팟을 선택하고 현지 시간대를 확인해 주세요.')
  if(session && sessionTimezone(session)!==timezone) return fail('기존 기록과 다른 시간대의 스팟으로 변경할 수 없습니다.')
  try {
    const originalStart=session && localParts(session.started_at,timezone),originalEnd=session && localParts(session.ended_at,timezone),day=originalStart?.date || date
    nextDate(day,0)
    let started_at,ended_at
    if(session && start===originalStart.time && end===originalEnd.time) {started_at=session.started_at;ended_at=session.ended_at}
    else {
      const longLegacy=session && Date.parse(session.ended_at)-Date.parse(session.started_at)>=86400000
      if(start===end && !longLegacy) return fail('시작과 종료 시간은 달라야 합니다.')
      const endDate=longLegacy ? originalEnd.date : end<start ? nextDate(day) : day
      started_at=session && start===originalStart.time ? session.started_at : localInstant(day,start,timezone)
      ended_at=session && end===originalEnd.time && endDate===originalEnd.date ? session.ended_at : localInstant(endDate,end,timezone)
    }
    if(Date.parse(ended_at)<=Date.parse(started_at)) return fail('종료 시각은 시작 시각 이후여야 합니다.')
    const endDate=localParts(ended_at,timezone).date
    return {started_at,ended_at,date:day,endDate,overnight:endDate!==day,nextDay:endDate===nextDate(day),timezone,error:''}
  } catch(e) {return fail(e instanceof RangeError ? '날짜를 확인해 주세요.' : e.message)}
}
