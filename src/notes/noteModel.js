export const noteCategories={goal:'달성 목표',practice:'연습 포인트'}
export const noteLimit=4000
export function noteContent(value) {
  if(typeof value!=='string' || !value.trim()) throw new Error('노트 내용을 입력해 주세요.')
  if([...value].length>noteLimit) throw new Error('노트는 4,000자 이내로 입력해 주세요.')
  return value
}
export function sortNotes(rows,category) {
  return rows.filter(row=>row.category===category).slice().sort((a,b)=>
    Number(a.is_completed)-Number(b.is_completed) ||
    b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id))
}
export function visibleNotes(rows,showCompleted,editingId) {
  return rows.filter(row=>!row.is_completed || showCompleted || row.id===editingId)
}
export function withoutDeletedNotes(rows,deletedIds) {
  return rows.filter(row=>!deletedIds.has(row.id))
}
export function noteError(error) {
  if(error?.code==='MUTATION_UNCONFIRMED')return '노트 저장 결과를 확인하지 못했습니다. 목록을 확인한 뒤 다시 시도해 주세요.'
  if(error?.code==='23514')return '저장 조건을 확인해 주세요. 연습 완료가 저장되지 않으면 관리자에게 노트 업데이트 적용 여부를 확인해 주세요.'
  if(['42P01','PGRST205'].includes(error?.code))return '노트 저장소가 아직 준비되지 않았습니다. 관리자에게 설정을 확인해 주세요.'
  if(['UNAUTHENTICATED','AUTH_CHANGED','NOT_CONFIGURED','42501'].includes(error?.code))return '로그인 상태를 확인한 뒤 다시 시도해 주세요.'
  if(error?.code==='INVALID_INPUT')return error.message
  if(error?.code==='PGRST116')return '노트가 변경되었거나 삭제되었습니다. 다시 불러와 주세요.'
  return '노트를 처리하지 못했습니다. 입력한 내용은 유지됩니다. 연결을 확인한 뒤 다시 시도해 주세요.'
}
