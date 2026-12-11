import {authenticatedClient,execute,result,pickFields,DataAccessError} from './dataAccess.js'
import {noteCategories,noteContent} from '../notes/noteModel.js'

function payload(input,creating=false) {
  const fields=pickFields(input,['category','content','is_completed'])
  if(creating && (!('category' in fields)||!('content' in fields)))throw new DataAccessError('분류와 내용을 입력해 주세요.','INVALID_INPUT')
  if('category' in fields && !Object.hasOwn(noteCategories,fields.category))throw new DataAccessError('노트 분류를 선택해 주세요.','INVALID_INPUT')
  if('content' in fields)try {fields.content=noteContent(fields.content)}catch(e){throw new DataAccessError(e.message,'INVALID_INPUT')}
  if('is_completed' in fields && typeof fields.is_completed!=='boolean')throw new DataAccessError('완료 상태를 확인해 주세요.','INVALID_INPUT')
  return fields
}
async function owned(userId) {
  const auth=await authenticatedClient()
  if(auth.userId!==userId)throw new DataAccessError('계정이 변경되었습니다. 다시 로그인해 주세요.','AUTH_CHANGED')
  return auth.client
}
export function listNotes(userId) {
  return execute(async()=>{
    const client=await owned(userId),rows=[]
    let cursor=null
    for(;;) {
      let query=client.from('surf_notes').select('*').eq('user_id',userId).order('id').limit(250)
      if(cursor)query=query.gt('id',cursor)
      const batch=await result(query)
      if(!batch.length)return rows
      rows.push(...batch);cursor=batch.at(-1).id
    }
  })
}
export function createNote(userId,input) {
  return execute(async()=>{
    const fields=payload(input,true),client=await owned(userId)
    return result(client.from('surf_notes').insert({...fields,user_id:userId}).select('*').single())
  })
}
export function updateNote(userId,id,input) {
  return execute(async()=>{
    const fields=payload(input),client=await owned(userId)
    return result(client.from('surf_notes').update(fields).eq('user_id',userId).eq('id',id).select('*').single())
  })
}
export function deleteNote(userId,id) {
  return execute(async()=>{
    const client=await owned(userId)
    return result(client.from('surf_notes').delete().eq('user_id',userId).eq('id',id).select('id').single())
  })
}
