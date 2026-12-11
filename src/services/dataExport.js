import {authenticatedClient,DataAccessError,result} from './dataAccess.js'
import {sessionParts,sessionTimezone} from '../lib/timezones.js'
import {savedConditionRows} from '../journal/savedConditions.js'
import {windResolution,windInventory,toKnots} from '../lib/windUnits.js'

const fail=()=>{throw new DataAccessError('계정 또는 기록 소유권을 확인하지 못했습니다. 다시 시도해 주세요.','EXPORT_OWNER_MISMATCH')}
async function pages(client,table,key,userId,child=false) {
  const rows=[],seen=new Set()
  let cursor=null
  for(;;){
    let query=client.from(table).select(child?'*, owner_session:surf_sessions!inner(user_id)':'*')
      .eq(child?'owner_session.user_id':'user_id',userId).order(key,{ascending:true}).limit(250)
    if(cursor!==null)query=query.gt(key,cursor)
    const batch=await result(query)
    if(!Array.isArray(batch))throw new DataAccessError('내보낼 기록을 읽지 못했습니다.','EXPORT_FAILED')
    if(!batch.length)break
    for(const row of batch){
      const owner=child?row.owner_session?.user_id:row.user_id
      if(owner!==userId || !row[key] || seen.has(row[key]))fail()
      seen.add(row[key])
      const {owner_session,...record}=row
      rows.push(record)
    }
    cursor=batch.at(-1)[key]
  }
  return rows
}

export function exportDocument({userId,nickname,spots,sessions,conditions,marine,equipment,preferences,notes=[],startedAt,completedAt}) {
  const bySpot=new Map(spots.map(s=>[s.id,s])),byCondition=new Map(conditions.map(c=>[c.session_id,c]))
  const summary=sessions.map(raw=>{
    const session={...raw,spot:bySpot.get(raw.spot_id),conditions:byCondition.get(raw.id)},zone=sessionTimezone(session)
    const condition=session.conditions || {}
    return {
      id:session.id,spot_id:session.spot_id,spot_name:session.spot?.name || null,
      local_date:zone?sessionParts(session).date:null,timezone:zone,timezone_status:zone?'resolved':'review_required',
      started_at_utc:session.started_at,ended_at_utc:session.ended_at,
      start_local:zone?sessionParts(session):null,end_local:zone?sessionParts(session,true):null,
      board_name:session.board_name,wetsuit:condition.wetsuit ?? null,
      overall_rating:session.overall_rating,wave_rating:session.wave_rating,performance_rating:session.performance_rating,crowd_level:session.crowd_level,
      notes:session.notes,effective_conditions:savedConditionRows(session).map(row=>({...row,wind_speed_unit:'m/s',wind_speed_kts:toKnots(row.values.wind_speed)})),
      wind_resolution:windResolution(condition),wind_inventory:windInventory(condition),
      tide_cycle_label:condition.tide_cycle_label ?? null,tide_convention:condition.tide_convention ?? null,tide_events:condition.tide_events || [],
    }
  })
  return {
    format:'wave-log-export',version:1,export_started_at:startedAt,export_completed_at:completedAt,
    account:{id:userId,nickname},
    units:{effective_wind_speed:'m/s',effective_wind_speed_kts:'kts',raw_wind_speed:'Use each raw record provenance; unknown units are not guessed.',wave_height:'m',wave_period:'s',temperature:'C',tide_height:'cm'},
    consistency:'Read-only paginated export, not a transaction snapshot. Avoid editing records during export.',
    tables:{surf_spots:spots,surf_sessions:sessions,surf_session_conditions:conditions,surf_session_marine_samples:marine,user_equipment:equipment,user_preferences:preferences,surf_notes:notes},
    journal_summary:summary,
  }
}
export async function exportMyData(expectedUserId) {
  try { return await readMyData(expectedUserId) } catch(error) {
    if(error instanceof DataAccessError)throw error
    throw new DataAccessError('데이터를 내보내지 못했습니다. 로그인 상태와 연결을 확인한 뒤 다시 시도해 주세요.','EXPORT_FAILED')
  }
}
async function readMyData(expectedUserId) {
  const startedAt=new Date().toISOString(),{client,userId}=await authenticatedClient()
  if(userId!==expectedUserId)fail()
  const spots=await pages(client,'surf_spots','id',userId)
  const sessions=await pages(client,'surf_sessions','id',userId)
  const conditions=await pages(client,'surf_session_conditions','session_id',userId,true)
  const marine=await pages(client,'surf_session_marine_samples','id',userId,true)
  const equipment=await pages(client,'user_equipment','id',userId)
  const notes=await pages(client,'surf_notes','id',userId)
  const preferences=await pages(client,'user_preferences','user_id',userId)
  const sessionIds=new Set(sessions.map(s=>s.id)),spotIds=new Set(spots.map(s=>s.id))
  if(sessions.some(s=>!spotIds.has(s.spot_id)) || [...conditions,...marine].some(c=>!sessionIds.has(c.session_id)))
    throw new DataAccessError('내보내는 동안 기록이 변경되었습니다. 다시 시도해 주세요.','EXPORT_CHANGED')
  const final=await client.auth.getUser()
  if(final.error || final.data?.user?.id!==userId)fail()
  const metadata=final.data.user.user_metadata || {}
  const nickname=[metadata.nickname,metadata.preferred_username,metadata.name].find(v=>typeof v==='string'&&v.trim()) || '서퍼'
  return exportDocument({userId,nickname,spots,sessions,conditions,marine,equipment,preferences,notes,startedAt,completedAt:new Date().toISOString()})
}
export function csvCell(value) {
  let text=value==null?'':typeof value==='object'?JSON.stringify(value):String(value)
  // Spreadsheet formula injection protection; JSON retains the unmodified text.
  if(typeof value==='string' && /^[\s\u0000-\u001f]*[=+@-]/u.test(text))text="'"+text
  return '"'+text.replaceAll('"','""')+'"'
}
export function exportCSV(document) {
  const fields=['id','local_date','timezone','timezone_status','spot_name','started_at_utc','ended_at_utc','start_local','end_local','board_name','wetsuit','overall_rating','wave_rating','performance_rating','crowd_level','notes','effective_conditions','wind_resolution','tide_cycle_label','tide_convention','tide_events']
  return '\uFEFF'+[fields.map(csvCell).join(','),...document.journal_summary.map(row=>fields.map(key=>csvCell(row[key])).join(','))].join('\r\n')
}
export function downloadExport(document,format) {
  if(!['json','csv'].includes(format))throw new Error('지원하지 않는 파일 형식입니다.')
  const blob=new Blob([format==='json'?JSON.stringify(document,null,2):exportCSV(document)],{type:format==='json'?'application/json;charset=utf-8':'text/csv;charset=utf-8'})
  const url=URL.createObjectURL(blob),a=window.document.createElement('a')
  a.href=url;a.download='wave-log-'+document.export_completed_at.slice(0,10)+'.'+format
  window.document.body.append(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
