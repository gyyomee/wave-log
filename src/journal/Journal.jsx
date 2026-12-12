import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { listSpots } from '../services/surfSpots'
import { listSessions, deleteSession } from '../services/surfSessions'
import {recordRouteState} from './routeState'
const SessionForm=lazy(()=>import('./SessionForm'))
import CalendarView from './CalendarView'
import Rows from './SessionRows'
import SessionDetail from './SessionDetail'
import JournalHeader from '../components/JournalHeader'
import Icon from '../components/Icon'
import {useJournalScroll} from './useJournalScroll'
import { getConditions } from '../services/sessionConditions'
import { boardNames, nameKey } from './suggestions'
import { recordedSpots, recordedSpotSelection } from './recordedSpots'
import { seoulParts, shiftMonth } from './dates'
import { sessionParts, calendarDate } from '../lib/timezones'
const Statistics=lazy(()=>import('./Statistics.jsx'))
import MyPage, {PreferencesPage} from '../preferences/MyPage'
import EquipmentManager from '../equipment/EquipmentManager'
import { useJournalRoute } from './useJournalRoute'
import { createForecastClient } from '../services/recommendationForecast'
const SurfNotes=lazy(()=>import('../notes/SurfNotes'))
const Recommendations=lazy(()=>import('../recommendations/Recommendations'))

export default function Journal() {
  const { user, signOut, completeAccountDeletion } = useAuth()
  const [forecastClient,setForecastClient]=useState(null)
  useEffect(()=>{const client=createForecastClient(user.id);setForecastClient(client);return()=>client.clear()},[user.id])
  const today = seoulParts(new Date()).date
  const [view, setView] = useState(() => { try { return localStorage.getItem('wave-log-view') === 'list' ? 'list' : 'calendar' } catch { return 'calendar' } })
  const [route,setRoute]=useJournalRoute()
  const page=route.page
  const [notesVisited,setNotesVisited]=useState(page==='notes')
  useEffect(()=>{if(page==='notes')setNotesVisited(true)},[page])
  const setPage=page=>setRoute({page,sessionId:route.sessionId})
  const [month, setMonth] = useState(today.slice(0,7))
  const [date, setDate] = useState(today)
  const [filter, setFilter] = useState('')
  const [boardFilter, setBoardFilter] = useState('')
  const [sort, setSort] = useState('date')
  const [spots, setSpots] = useState([])
  const [sessions, setSessions] = useState([])
  const recorded=useMemo(()=>recordedSpots(spots,sessions,user.id),[spots,sessions,user.id])
  const activeFilter=recordedSpotSelection(filter,recorded)
  const selected=sessions.find(s=>s.id===route.sessionId) || null
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const removing=useRef(false)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  useEffect(()=>{
    if(!loading && !loadError && filter!==activeFilter)setFilter(activeFilter)
  },[loading,loadError,filter,activeFilter])
  const journalScroll=useJournalScroll(page,loading)
  useEffect(() => { try { localStorage.setItem('wave-log-view', view) } catch { /* Storage may be blocked. */ } }, [view])
  useEffect(() => {
    let active = true
    setLoading(true); setLoadError('')
    async function load() {
      try {
        const foundSpots = await listSpots()
        const all = []
        for (let offset = 0; ; offset += 100) {
          const batch = await listSessions({ limit: 100, offset, includeConditions: true })
          if (!active) return
          all.push(...batch)
          if (batch.length < 100) break
        }
        if (active) { setSpots(foundSpots); setSessions(all) }
      } catch(e) { if (active) setLoadError('기록을 불러오지 못했습니다. 로그인 상태와 연결을 확인해 주세요.') }
      finally { if (active) setLoading(false) }
    }
    load()
    return () => { active = false }
  }, [revision,user.id])
  const nickname = [user.user_metadata?.nickname, user.user_metadata?.preferred_username, user.user_metadata?.name, user.user_metadata?.full_name].find(n => typeof n === 'string' && n.trim()) || '서퍼'
  function navigate(next) { setRoute({page:next}); setError('') }
  function open(s) { journalScroll.remember(s.id); setRoute({page:'detail',sessionId:s.id}); setError('') }
  function returnToCalendar() { journalScroll.restore(); setView('calendar'); navigate('journal') }
  async function saved(s) {
    try { s = { ...s, conditions: await getConditions(s.id) } }
    catch { s = { ...s, conditions: null, conditionsError: true }; setRevision(x=>x+1) }
    setSessions(old => [s, ...old.filter(x => x.id !== s.id)].sort((a,b) => Date.parse(b.started_at) - Date.parse(a.started_at)))
    setDate(sessionParts(s).date); setMonth(sessionParts(s).date.slice(0,7))
    setRoute({page:'detail',sessionId:s.id},{replace:true}); setError('')
  }
  async function remove() {
    if(removing.current || !selected)return
    if (!window.confirm('이 서핑 기록을 삭제할까요? 삭제한 기록은 복구할 수 없습니다.')) return
    removing.current=true;setBusy(true); setError('')
    try { await deleteSession(selected.id); setSessions(old => old.filter(s => s.id !== selected.id)); navigate('journal') }
    catch(e) { setError('기록을 삭제하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.') }
    finally { removing.current=false;setBusy(false) }
  }
  async function logout() {
    setBusy(true); setError('')
    try { await signOut() } catch { setError('로그아웃하지 못했습니다. 다시 시도해 주세요.') } finally { setBusy(false) }
  }
  const recordState=recordRouteState(page,loading,loadError,selected)
  const visible = sessions.filter(s => !activeFilter || s.spot_id === activeFilter)
  const boards = boardNames(sessions)
  const listed = visible.filter(s => !boardFilter || nameKey(s.board_name) === boardFilter).slice().sort((a,b) => (sort === 'board' ? nameKey(a.board_name).localeCompare(nameKey(b.board_name), 'ko') : 0) || Date.parse(b.started_at) - Date.parse(a.started_at))
  const daily = visible.filter(s => calendarDate(s) === date)
  function move(delta) { const next = shiftMonth(month, delta); setMonth(next); setDate(next + '-01') }
  return <div className="journal-shell">
    <JournalHeader/>
    <nav className="journal-nav" aria-label="메인 메뉴">{[['journal','캘린더'],['recommendations','파도 예보'],['account','마이페이지']].map(([key,label]) => <button key={key} disabled={busy} aria-current={(page === key || key==='account' && ['statistics','preferences','equipment','notes'].includes(page)) ? 'page' : undefined} onClick={() => navigate(key)}>{label}</button>)}</nav>
    <main className="journal-content">
      {loadError && !['account','preferences','equipment','notes','recommendations'].includes(page) && <div className="form-message error" role="alert">{loadError}<button onClick={() => setRevision(x => x + 1)}>다시 불러오기</button></div>}
      {error && <div className="form-message error" role="alert">{error}{page === 'journal' && <button onClick={() => setRevision(x => x + 1)}>다시 불러오기</button>}</div>}
      <Suspense fallback={<p role="status">화면 불러오는 중...</p>}>
      {(notesVisited||page==='notes') && <div hidden={page!=='notes'}><SurfNotes key={user.id} userId={user.id}/></div>}
      {page==='notes' ? null : recordState==='loading' ? <p role="status">기록 불러오는 중...</p> : recordState==='error' ? <p>기록을 확인한 뒤 다시 시도해 주세요.</p> : recordState==='missing' ? <p role="alert">기록을 찾을 수 없습니다. 캘린더에서 다른 기록을 선택해 주세요.</p> : page === 'account' ? <MyPage nickname={nickname} busy={busy} onStatistics={()=>navigate('statistics')} onEquipment={()=>navigate('equipment')} onNotes={()=>navigate('notes')} onSettings={()=>navigate('preferences')} onLogout={logout}/> :
      page === 'preferences' ? <PreferencesPage userId={user.id} onDeleted={completeAccountDeletion}/> :
      page === 'equipment' ? <EquipmentManager/> :
      page === 'recommendations' ? <Suspense fallback={<p role="status">예보 화면 불러오는 중...</p>}><Recommendations sessions={sessions} spots={spots} userId={user.id} client={forecastClient} loading={loading} error={loadError} onOpenSession={id=>{const session=sessions.find(s=>s.id===id && s.user_id===user.id);if(session)open(session)}}/></Suspense> :
      page === 'statistics' ? <Statistics sessions={sessions} spots={spots} loading={loading} error={loadError}/> :
      page === 'add' || page === 'edit' ? loading ? <p role="status">스팟 불러오는 중...</p> : <SessionForm key={selected?.id || 'new'} session={page === 'edit' ? selected : null} spots={spots} boards={boards} initialDate={date} onSpot={s => setSpots(old => [...old.filter(x => x.id !== s.id),s])} onSaved={saved} onCancel={() => navigate('journal')} /> :
      page === 'detail' && selected ? <SessionDetail session={selected} busy={busy} onEdit={()=>setPage('edit')} onDelete={remove} onReturn={returnToCalendar}/> :
      <section><div className="toolbar"><h2>서핑 기록</h2><div className="segments" aria-label="보기">{[['calendar','캘린더'],['list','목록']].map(([key,label]) => <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}</div></div>
        <label className="spot-filter">스팟<select value={activeFilter} onChange={e => setFilter(e.target.value)}><option value="">전체 스팟</option>{recorded.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}</select></label>
        {view === 'list' && <div className="board-filters"><label>서핑보드<select value={boardFilter} onChange={e => setBoardFilter(e.target.value)}><option value="">전체</option>{boards.map(b => <option key={nameKey(b)} value={nameKey(b)}>{b}</option>)}</select></label><label>정렬<select value={sort} onChange={e => setSort(e.target.value)}><option value="date">최신순</option><option value="board">서핑보드순</option></select></label></div>}
        {loading ? <p role="status">기록 불러오는 중...</p> : loadError ? null : view === 'list' ? <Rows sessions={listed} open={open} /> : <>
          <div className="toolbar month-nav"><button title="이전 달" aria-label="이전 달" onClick={() => move(-1)}><Icon name="left"/></button><h3>{month.replace('-', '년 ')}월</h3><button title="다음 달" aria-label="다음 달" onClick={() => move(1)}><Icon name="right"/></button></div>
          <CalendarView month={month} sessions={visible} date={date} today={today} onDateChange={setDate} />
          {!visible.some(s => calendarDate(s)?.startsWith(month)) && <p className="empty">이번 달의 첫 서핑을 기록해 보세요.</p>}
          <div className="toolbar day-toolbar"><h3>{date}</h3><button onClick={() => navigate('add')}><Icon name="plus"/>기록 추가</button></div><Rows sessions={daily} open={open} showConditions />
          {visible.some(s=>!calendarDate(s)) && <section><h3>시간대 확인이 필요한 기록</h3><p>달력 날짜를 추정하지 않고 원본 UTC 시각으로 표시합니다.</p><Rows sessions={visible.filter(s=>!calendarDate(s))} open={open}/></section>}
        </>}
      </section>}
      </Suspense>
    </main>
  </div>
}
