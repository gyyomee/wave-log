export class DataAccessError extends Error {
  constructor(message, code = 'DATA_ERROR', cause) {
    super(message, { cause })
    this.name = 'DataAccessError'
    this.code = code
  }
}

export function pickFields(input, allowed) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new DataAccessError('Expected a record object.', 'INVALID_INPUT')
  }
  const result = {}
  for (const [key, value] of Object.entries(input)) {
    if (!allowed.includes(key)) throw new DataAccessError('Unsupported field: ' + key, 'INVALID_INPUT')
    if (value !== undefined) result[key] = value
  }
  if (!Object.keys(result).length) throw new DataAccessError('No fields supplied.', 'INVALID_INPUT')
  return result
}

export function timestamp(value) {
  if (typeof value !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/i.test(value) || !Number.isFinite(Date.parse(value))) {
    throw new DataAccessError('Use an ISO timestamp with Z or an explicit UTC offset.', 'INVALID_INPUT')
  }
  return new Date(value).toISOString()
}

export async function execute(operation) {
  try {
    return await operation()
  } catch (error) {
    if (error instanceof DataAccessError) throw error
    throw new DataAccessError(error.message || 'Data request failed.', error.code || 'DATA_ERROR', error)
  }
}

export async function authenticatedClient({ pin = false } = {}) {
  // Lazy loading also lets pure validation tests run without browser configuration.
  const { supabase } = await import('../lib/supabase.js')
  if (!supabase) throw new DataAccessError('Supabase is not configured.', 'NOT_CONFIGURED')
  const token = pin ? (await supabase.auth.getSession()).data.session?.access_token : null
  if (pin && !token) throw new DataAccessError('Sign in before accessing records.', 'UNAUTHENTICATED')
  const { data, error } = await supabase.auth.getUser(token || undefined)
  if (error) throw error
  if (!data.user) throw new DataAccessError('Sign in before accessing records.', 'UNAUTHENTICATED')
  return { client: supabase, userId: data.user.id, token }
}

export async function result(query) {
  const { data, error } = await query
  if (error) throw error
  return data
}

export function mutationRow(row,expected={},key='id') {
  if(!row || Array.isArray(row) || typeof row[key]!=='string' || !row[key] ||
    Object.entries(expected).some(([field,value])=>row[field]!==value))
    throw new DataAccessError('Mutation response could not be confirmed.','MUTATION_UNCONFIRMED')
  return row
}

export function mutationMessage(error,action) {
  if(error?.code==='PWL06')return '다른 기기나 탭에서 수정한 기록입니다. 최신 기록을 확인해 주세요.'
  if(error?.code==='PWL07')return '새 버전이 필요합니다. 입력을 복사한 뒤 앱을 새로고침해 주세요.'
  const verb=action==='delete'?'삭제':'저장'
  if(['PGRST202','42883','42P01','PGRST205'].includes(error?.code))return '데이터베이스 업데이트가 필요합니다. 관리자에게 문의해 주세요.'
  if(['AUTH_CHANGED','UNAUTHENTICATED','42501'].includes(error?.code))return '로그인 상태와 접근 권한을 확인해 주세요.'
  if(error?.code==='PWL02')return '현재 계정에서 이 기록을 확인할 수 없습니다. 목록을 다시 불러와 주세요.'
  if(error?.code==='PWL01')return '이 저장 요청을 다시 확인할 수 없습니다. 기록 목록을 확인해 주세요.'
  if(['DATA_ERROR','MUTATION_UNCONFIRMED'].includes(error?.code) || !error?.code)
    return verb+' 결과를 확인하지 못했습니다. 다시 시도해 주세요.'
  return verb+'하지 못했습니다. 입력 내용이나 연결을 확인한 뒤 다시 시도해 주세요.'
}
