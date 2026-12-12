import Icon from '../components/Icon'
import AccountDataManagement from './AccountDataManagement'
import WindUnitControl from './WindUnitControl'
import WaveRangeControl from './WaveRangeControl'

export default function MyPage({nickname,busy,onStatistics,onEquipment,onSettings,onNotes,onLogout}) {
  return <section><h2>마이페이지</h2><p className="nickname">{nickname}</p><div className="mypage-menu">
    <button type="button" onClick={onStatistics}>내 서핑 통계 <Icon name="right"/></button>
    <button type="button" onClick={onNotes}>나의 서핑 노트 <Icon name="right"/></button>
    <button type="button" onClick={onEquipment}>내 장비 관리 <Icon name="right"/></button>
    <button type="button" onClick={onSettings}>환경설정 <Icon name="right"/></button>
    <button type="button" disabled={busy} onClick={onLogout}>{busy ? '로그아웃 중...' : '로그아웃'}</button>
  </div></section>
}
export function PreferencesPage({userId,onDeleted}={}) {
  return <section><h2>환경설정</h2><WindUnitControl/><WaveRangeControl key={userId} userId={userId}/><AccountDataManagement userId={userId} onDeleted={onDeleted}/></section>
}
