import {validLocation} from './conditionModel.js'
import {spotTimezone} from '../lib/timezones.js'
export function spotGuidance({spot,name,mode,locating=false}) {
  if(locating || validLocation(spot) || !name?.trim())return ''
  const domestic=spot ? spotTimezone(spot)==='Asia/Seoul' : mode==='kakao'
  return domestic ? '위치를 선택하면 파도 정보를 자동으로 불러올 수 있어요.' : '검색 결과를 선택하거나 지도에서 위치를 지정해 주세요.'
}
