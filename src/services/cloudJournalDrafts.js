import {authenticatedClient,DataAccessError,execute,mutationRow,result} from './dataAccess.js'

async function owned(userId) {
  const auth=await authenticatedClient()
  if(auth.userId!==userId)throw new DataAccessError('Account changed.','AUTH_CHANGED')
  return auth.client
}
export function listCloudDrafts(userId) {
  return execute(async()=>{
    const client=await owned(userId)
    const list=await result(client.rpc('list_journal_drafts'))
    if(!Array.isArray(list?.drafts)||!Number.isFinite(Date.parse(list.server_now)))
      throw new DataAccessError('Draft list unavailable.','DRAFT_READ_FAILED')
    return {...list,receivedAt:performance.now()}
  })
}
export function openCloudDraft(userId,id) {
  return execute(async()=>{
    const client=await owned(userId)
    const row=await result(client.rpc('open_journal_draft',{p_id:id}))
    if(!row)throw new DataAccessError('Draft unavailable.','PWL04')
    return timed(mutationRow(row,{id,user_id:userId}))
  })
}
export function saveCloudDraft(userId,current,payload) {
  return execute(async()=>{
    const client=await owned(userId)
    const row=mutationRow(await result(client.rpc('save_journal_draft',{
      p_id:current?.id??null,p_revision:current?.revision??null,p_payload:payload,
    })),current?{id:current.id}:{})
    return timed(row)
  })
}
function timed(row) {
  if(!Number.isInteger(row.revision)||!Number.isFinite(Date.parse(row.expires_at))||
    !Number.isFinite(Date.parse(row.server_now)))
    throw new DataAccessError('Draft response unconfirmed.','MUTATION_UNCONFIRMED')
  return {...row,receivedAt:performance.now()}
}
export function deleteCloudDraft(userId,id,revision) {
  return execute(async()=>{
    const client=await owned(userId)
    const rows=await result(client.from('journal_drafts').delete().eq('user_id',userId).eq('id',id).eq('revision',revision).select('id'))
    if(!Array.isArray(rows)||rows.length!==1)throw new DataAccessError('Draft delete unconfirmed.','MUTATION_UNCONFIRMED')
    return mutationRow(rows[0],{id})
  })
}
export function cloudDraftError(error) {
  if(error?.code==='PWL04')return '삭제되었거나, 만료 또는 최종 저장된 임시저장입니다. 목록을 다시 확인해 주세요.'
  if(error?.code==='PWL05')return '다른 화면에서 임시저장이 바뀌었습니다. 입력은 이 화면에 남아 있습니다. 최신 임시저장을 확인해 주세요.'
  if(['PGRST202','PGRST205','42P01'].includes(error?.code))return '임시저장 기능을 사용하려면 DB 업데이트가 필요합니다.'
  return '임시저장 결과를 확인하지 못했습니다. 연결과 임시저장 목록을 확인해 주세요.'
}
