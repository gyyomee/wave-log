import {nameKey} from './suggestions.js'

export function listJournalSessions(sessions,spot,board,sort){
  return sessions.filter(s=>(!spot||s.spot_id===spot) && (!board||nameKey(s.board_name)===board))
    .sort((a,b)=>(sort==='board'?nameKey(a.board_name).localeCompare(nameKey(b.board_name),'ko'):0) ||
      Date.parse(b.started_at)-Date.parse(a.started_at))
}

export function SpotFilter({spots,value,onChange,compact=false}){
  return <label className={compact?'journal-filter-spot':'spot-filter'}>
    <span className={compact?'sr-only':undefined}>스팟</span>
    <select value={value} onChange={e=>onChange(e.target.value)}>
      <option value="">전체 스팟</option>{spots.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}
    </select>
  </label>
}

export default function JournalFilters({spots,boards,spot,board,sort,onSpot,onBoard,onSort}){
  return <div className="journal-list-filters" role="group" aria-label="기록 필터">
    <SpotFilter spots={spots} value={spot} onChange={onSpot} compact/>
    <label><span className="sr-only">서핑보드</span><select value={board} onChange={e=>onBoard(e.target.value)}>
      <option value="">전체 보드</option>{boards.map(b=><option key={nameKey(b)} value={nameKey(b)}>{b}</option>)}
    </select></label>
    <label className="journal-filter-sort"><span className="sr-only">정렬</span><select value={sort} onChange={e=>onSort(e.target.value)}>
      <option value="date">최신순</option><option value="board">서핑보드순</option>
    </select></label>
  </div>
}
