import {authenticatedClient,DataAccessError,result} from './dataAccess.js'
export async function validateTidesForSave(events) {
  if(!events.length)return
  const {client}=await authenticatedClient()
  let valid
  try {valid=await result(client.rpc('wave_log_valid_tides',{items:events}))}
  catch {throw new DataAccessError('조석 정보를 확인하지 못했습니다. 연결을 확인한 뒤 다시 저장해 주세요.','TIDE_VALIDATION_FAILED')}
  if(valid!==true)throw new DataAccessError('조석 시각이나 지역 설정을 저장할 수 없습니다. 입력을 확인해 주세요. 해외 조석은 서버의 시간대 지원 업데이트가 필요할 수 있습니다.','TIDE_VALIDATION_FAILED')
}
