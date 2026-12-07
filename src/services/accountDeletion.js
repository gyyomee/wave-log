import {authenticatedClient,DataAccessError} from './dataAccess.js'
export const deletionErrors={
  DELETION_DISABLED:'회원 탈퇴 설정이 아직 완료되지 않았습니다. 데이터는 삭제되지 않았습니다.',
  NOT_CONFIGURED:'회원 탈퇴 설정이 아직 완료되지 않았습니다. 데이터는 삭제되지 않았습니다.',
  UNAUTHENTICATED:'로그인 상태를 확인해 주세요.',
  REAUTH_REQUIRED:'보안을 위해 로그아웃한 뒤 카카오로 다시 로그인하고 탈퇴를 진행해 주세요.',
  CONFIRM_REQUIRED:'삭제 안내에 동의하고 회원 탈퇴를 정확히 입력해 주세요.',
  IDENTITY_REVIEW_REQUIRED:'카카오 연결 정보를 확인해야 합니다. 계정은 삭제되지 않았습니다.',
  STORAGE_REVIEW_REQUIRED:'저장된 파일의 정리가 먼저 필요합니다. 관리자에게 문의해 주세요. 계정은 삭제되지 않았습니다.',
  SCHEMA_REVIEW_REQUIRED:'데이터 삭제 관계를 확인해야 합니다. 관리자에게 문의해 주세요. 계정은 삭제되지 않았습니다.',
  DELETION_BUSY:'이미 탈퇴 요청이 처리 중입니다. 잠시 후 상태를 확인해 주세요.',
  UNLINK_FAILED:'카카오 연결 해제를 확인하지 못했습니다. 계정 데이터는 삭제하지 않았습니다. 반복되면 관리자에게 문의해 주세요.',
  CHECKPOINT_FAILED:'카카오 연결은 해제되었지만 처리 상태를 저장하지 못했습니다. 탈퇴 완료가 아닙니다. 관리자에게 문의해 주세요.',
  AUTH_DELETE_FAILED:'카카오 연결은 해제되었지만 계정 삭제를 완료하지 못했습니다. 탈퇴 완료가 아닙니다. 잠시 후 다시 시도해 주세요.',
  DELETE_UNCERTAIN:'탈퇴 결과를 확인하지 못했습니다. 완료로 간주하지 마세요. 관리자에게 처리 상태를 확인해 주세요.',
}
export async function requestAccountDeletion(expectedUserId,confirmation) {
  if(confirmation!=='회원 탈퇴')throw new DataAccessError(deletionErrors.CONFIRM_REQUIRED,'CONFIRM_REQUIRED')
  let access
  try {access=await authenticatedClient()}catch{throw new DataAccessError(deletionErrors.UNAUTHENTICATED,'UNAUTHENTICATED')}
  const {client,userId}=access
  if(userId!==expectedUserId)throw new DataAccessError('계정이 변경되었습니다. 다시 확인해 주세요.','AUTH_CHANGED')
  let response
  try {response=await client.functions.invoke('delete-account',{body:{confirmation}})}catch{throw new DataAccessError(deletionErrors.DELETE_UNCERTAIN,'DELETE_UNCERTAIN')}
  const {data,error}=response
  if(error || data?.deleted!==true){
    let details=data
    try {if(error?.context?.json)details=await error.context.json()}catch{/* Never surface raw server errors or tokens. */}
    const code=details?.code || 'DELETE_UNCERTAIN'
    throw new DataAccessError(deletionErrors[code] || deletionErrors.DELETE_UNCERTAIN,code)
  }
  return true
}
