import { sessionParts, sessionTimezone } from '../lib/timezones'
import { cleanName } from './suggestions'
import { WaveSummary } from './CalendarView'
import Icon from '../components/Icon'

export default function SessionRows({sessions,open,showConditions=false}) {
  return sessions.length ? <ul className="session-list">{sessions.map(session=>{
    const start=sessionParts(session),end=sessionParts(session,true)
    return <li key={session.id}><button id={'journal-entry-'+session.id} onClick={()=>open(session)}>
      <span className="session-entry-main"><strong>{session.spot?.name || '스팟'}</strong>
        <small>{start.date} · {start.time} ~ {end.date!==start.date ? end.date+' ' : ''}{end.time}{!sessionTimezone(session) && ' UTC · 시간대 미확인'}</small>
        <span className="session-board">{cleanName(session.board_name) || '보드 미입력'}</span>
        {!showConditions && <small>파도 평점 {session.wave_rating ? session.wave_rating+'/5' : '미평가'}</small>}
      </span>
      <WaveSummary session={session}/>
      <Icon name="right"/>
    </button></li>
  })}</ul> : <p className="empty">아직 서핑 기록이 없습니다.</p>
}
