import { authenticatedClient, execute, result, DataAccessError, mutationRow } from './dataAccess.js'
import { cleanName, nameKey } from '../journal/suggestions.js'
export function equipmentName(value) {
  const name=cleanName(value)
  if(!name || name.length>200) throw new DataAccessError('장비 이름은 1~200자로 입력해 주세요.','INVALID_INPUT')
  return name
}
async function owned(expectedUserId,pin=false) {
  const auth=await authenticatedClient({pin})
  if(auth.userId!==expectedUserId) throw new DataAccessError('계정이 변경되었습니다. 다시 로그인해 주세요.','AUTH_CHANGED')
  return auth
}
export function listEquipment(userId) {
  return execute(async()=>{
    const {client}=await owned(userId),rows=[]
    for(let offset=0;;offset+=100) {
      const batch=await result(client.from('user_equipment').select('*').eq('user_id',userId).order('name').order('id').range(offset,offset+99))
      rows.push(...batch);if(batch.length<100) return rows
    }
  })
}
export function registerEquipment(userId,board,wetsuit) {
  return execute(async()=>{
    const p_board=cleanName(board) ? equipmentName(board) : null,p_wetsuit=cleanName(wetsuit) ? equipmentName(wetsuit) : null
    if(!p_board && !p_wetsuit) return []
    const {client,token}=await owned(userId,true)
    const rpc=client.rpc('register_my_equipment',{p_board,p_wetsuit})
    return equipmentMutationRows(await result(rpc.setHeader('Authorization','Bearer '+token)),userId,p_board,p_wetsuit)
  })
}
export function equipmentMutationRows(rows,userId,board,wetsuit) {
  const expected=[['surfboard',board],['wetsuit',wetsuit]].filter(([,name])=>name)
  if(!Array.isArray(rows)||rows.length!==expected.length||new Set(rows.map(r=>r?.id)).size!==expected.length)
    throw new DataAccessError('Equipment registration not confirmed.','MUTATION_UNCONFIRMED')
  for(const [type,name] of expected){
    const row=mutationRow(rows.find(r=>r?.equipment_type===type),{user_id:userId,is_active:true})
    if(typeof row.name!=='string'||nameKey(row.name)!==nameKey(name))
      throw new DataAccessError('Unexpected equipment name.','MUTATION_UNCONFIRMED')
  }
  return rows
}
export function renameEquipment(userId,id,name) {
  return execute(async()=>{
    const value=equipmentName(name),{client}=await owned(userId)
    return mutationRow(await result(client.from('user_equipment').update({name:value}).eq('user_id',userId).eq('id',id).select('*').single()),{id,user_id:userId,name:value})
  })
}
export function archiveEquipment(userId,id) {
  return execute(async()=>{
    const {client}=await owned(userId)
    return mutationRow(await result(client.from('user_equipment').update({is_active:false}).eq('user_id',userId).eq('id',id).select('*').single()),{id,user_id:userId,is_active:false})
  })
}
