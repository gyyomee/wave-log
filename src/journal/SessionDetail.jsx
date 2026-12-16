import { sessionParts, sessionTimezone } from '../lib/timezones'
import { ratings } from './dates'
import ConditionsDetail from './ConditionsDetail'
import Icon from '../components/Icon'

export default function SessionDetail({session,busy,readOnly=false,onEdit,onDelete,onReturn}) {
  const start=sessionParts(session),end=sessionParts(session,true),zone=sessionTimezone(session)
  return <section className="journal-detail">
    <header className="detail-heading">
      <h2 className="spot-title">{session.spot?.name || '서핑 기록'}</h2>
      <p className="detail-time"><time dateTime={session.started_at}>{start.date} {start.time}</time> ~ <time dateTime={session.ended_at}>{end.date!==start.date ? end.date+' ' : ''}{end.time}</time></p>
      <p className="condition-note">{zone ? zone+' 현지 시각' : '시간대 미확인: 원본 UTC 시각으로 표시합니다. 과거 날짜는 추정하지 않습니다.'}</p>
      <div className="actions journal-detail-actions">{readOnly?<small>기존 기록 수정·삭제는 연결 후 사용할 수 있습니다.</small>:<><button disabled={busy} onClick={onEdit}>수정</button><button className="danger" disabled={busy} onClick={onDelete}>{busy ? '삭제 중...' : '삭제'}</button></>}</div>
    </header>
    <dl className="session-summary"><div><dt>서핑보드</dt><dd>{session.board_name || '미입력'}</dd></div>{Object.entries(ratings).map(([key,label])=><div key={key}><dt>{key==='wave_rating' ? '파도 평점' : label}</dt><dd>{session[key] ? session[key]+'/5' : '미평가'}</dd></div>)}</dl>
    <p className="notes">{session.notes || '메모가 없습니다.'}</p>
    <ConditionsDetail session={session}/>
    <button className="return-calendar" type="button" disabled={busy} onClick={onReturn}><Icon name="back"/>캘린더로 돌아가기</button>
  </section>
}
