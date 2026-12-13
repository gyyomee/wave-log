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
import { mutationMessage } from '../services/dataAccess'
import CloudDraftList from './CloudDraftList'
import {readJournalDraft} from './journalDraft'
import { boardNames } from './suggestions'
import JournalFilters, {SpotFilter,listJournalSessions} from './JournalFilters'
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
const journalData={listSpots,listSessions,deleteSession}

export default function Journal({data=journalData}) {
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
  const deletedSessions=useRef(new Set()),loadGeneration=useRef(0)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const [cloudDraft,setCloudDraft]=useState(null)
  useEffect(()=>{
    if(!loading && !loadError && filter!==activeFilter)setFilter(activeFilter)
  },[loading,loadError,filter,activeFilter])
  const journalScroll=useJournalScroll(page,loading)
  useEffect(() => { try { localStorage.setItem('wave-log-view', view) } catch { /* Storage may be blocked. */ } }, [view])
  useEffect(() => {
    let active = true
    const ticket=++loadGeneration.current
    const current=()=>active && ticket===loadGeneration.current
    setLoading(true); setLoadError('')
    async function load() {
      try {
        const foundSpots = await data.listSpots()
        const all = []
        for (let offset = 0; ; offset += 100) {
          const batch = await data.listSessions({ limit: 100, offset, includeConditions: true })
          if (!current()) return
          all.push(...batch)
          if (batch.length < 100) break
        }
        if (current()) { setSpots(foundSpots); setSessions(all.filter(s=>!deletedSessions.current.has(s.id))) }
      } catch(e) { if (current()) setLoadError('기록을 불러오지 못했습니다. 로그인 상태와 연결을 확인해 주세요.') }
      finally { if (current()) setLoading(false) }
    }
    load()
    return () => { active = false }
  }, [revision,user.id,data])
  const nickname = [user.user_metadata?.nickname, user.user_metadata?.preferred_username, user.user_metadata?.name, user.user_metadata?.full_name].find(n => typeof n === 'string' && n.trim()) || '서퍼'
  function navigate(next) { setCloudDraft(null);setRoute({page:next}); setError('') }
  function openDraft(draft) {
    try {setCloudDraft(readJournalDraft(user.id,null)?null:draft)}catch{setCloudDraft(null)}
    setRoute({page:'add'});setError('')
  }
  function open(s) { journalScroll.remember(s.id); setRoute({page:'detail',sessionId:s.id}); setError('') }
  function returnToCalendar() { journalScroll.restore(); setView('calendar'); navigate('journal') }
  function saved(s,{navigate:openSaved=true}={}) {
    if(deletedSessions.current.has(s.id))return
    loadGeneration.current++
    setSpots(old=>[...old.filter(spot=>spot.id!==s.spot.id),s.spot])
    setSessions(old => [s, ...old.filter(x => x.id !== s.id)].sort((a,b) => Date.parse(b.started_at) - Date.parse(a.started_at)))
    setRevision(x=>x+1)
    if(!openSaved)return
    setDate(sessionParts(s).date); setMonth(sessionParts(s).date.slice(0,7))
    setRoute({page:'detail',sessionId:s.id},{replace:true}); setError('')
  }
  async function remove() {
    if(removing.current || !selected)return
    if (!window.confirm('이 서핑 기록을 삭제할까요? 삭제한 기록은 복구할 수 없습니다.')) return
    removing.current=true;setBusy(true); setError('')
    try {
      await data.deleteSession(selected.id,user.id)
      deletedSessions.current.add(selected.id);loadGeneration.current++
      setSessions(old => old.filter(s => s.id !== selected.id));setRevision(x=>x+1);navigate('journal')
    }
    catch(e) { setError(mutationMessage(e,'delete')) }
    finally { removing.current=false;setBusy(false) }
  }
  async function logout() {
    setBusy(true); setError('')
    try { await signOut() } catch { setError('로그아웃하지 못했습니다. 다시 시도해 주세요.') } finally { setBusy(false) }
  }
  const recordState=recordRouteState(page,loading,loadError,selected)
  const visible = sessions.filter(s => !activeFilter || s.spot_id === activeFilter)
  const boards = boardNames(sessions)
  const listed = view==='list'?listJournalSessions(sessions,activeFilter,boardFilter,sort):[]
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
      page === 'add' || page === 'edit' ? loading ? <p role="status">스팟 불러오는 중...</p> : <SessionForm key={page==='edit'?selected.id:cloudDraft?.id??'new'} userId={user.id} session={page === 'edit' ? selected : null} cloudDraft={page==='add'?cloudDraft:null} spots={spots} initialDate={date} onSaved={saved} onCancel={() => navigate('journal')} persist={data.persist} conditionApi={data.conditions} spotSearch={data.spotSearch}/> :
      page === 'detail' && selected ? <SessionDetail session={selected} busy={busy} onEdit={()=>setPage('edit')} onDelete={remove} onReturn={returnToCalendar}/> :
      <section><div className="toolbar"><h2>서핑 기록</h2><div className="segments" aria-label="보기">{[['calendar','캘린더'],['list','목록']].map(([key,label]) => <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}</div></div>
        <CloudDraftList userId={user.id} onOpen={openDraft}/>
        {view==='list' ? <JournalFilters spots={recorded} boards={boards} spot={activeFilter} board={boardFilter} sort={sort} onSpot={setFilter} onBoard={setBoardFilter} onSort={setSort}/> :
          <SpotFilter spots={recorded} value={activeFilter} onChange={setFilter}/>}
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
