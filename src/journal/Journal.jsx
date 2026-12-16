import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { useAuth } from '../auth/useAuth'
import { listSpots } from '../services/surfSpots'
import { listSessions, deleteSession, getJournalSnapshot } from '../services/surfSessions'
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
import {cacheJournal,listLocal,readContext} from '../offline/store'
import {useJournalQueue} from '../offline/useJournalQueue'
import {JournalDeviceStatus,LocalDraftList} from '../offline/JournalDeviceStatus'
import {useOfflineReady} from '../offline/pwa'
import { boardNames } from './suggestions'
import JournalFilters, {SpotFilter,listJournalSessions} from './JournalFilters'
import { recordedSpots, recordedSpotSelection } from './recordedSpots'
import { seoulParts, shiftMonth } from './dates'
import { sessionParts, calendarDate } from '../lib/timezones'
const Statistics=lazy(()=>import('./Statistics.jsx'))
import MyPage, {PreferencesPage} from '../preferences/MyPage'
import EquipmentManager from '../equipment/EquipmentManager'
import {useEquipment} from '../equipment/EquipmentContext'
import { useJournalRoute } from './useJournalRoute'
import { createForecastClient } from '../services/recommendationForecast'
const SurfNotes=lazy(()=>import('../notes/SurfNotes'))
const Recommendations=lazy(()=>import('../recommendations/Recommendations'))
const journalData={listSpots,listSessions,deleteSession}

export default function Journal({data=journalData}) {
  const { user, signOut, completeAccountDeletion,offlineIdentity } = useAuth()
  const {syncJournalEquipment}=useEquipment()
  const durable=data===journalData
  const queue=useJournalQueue(user.id,durable&&!offlineIdentity,saved,durable)
  const offline=queue.offline||!!offlineIdentity
  const installReady=useOfflineReady()
  const [forecastClient,setForecastClient]=useState(null)
  useEffect(()=>{const client=createForecastClient(user.id,{persistent:durable});setForecastClient(client);return()=>client.clear()},[user.id,durable])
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
  const [cloudRevision,setCloudRevision]=useState(0)
  const [editSnapshot,setEditSnapshot]=useState(null)
  const [recovery,setRecovery]=useState(null)
  const [localDraft,setLocalDraft]=useState(null)
  const [localRevision,setLocalRevision]=useState(0)
  const [hasCache,setHasCache]=useState(false)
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
      let restored=false,version
      if(durable)try {
        const cached=await readContext(user.id,'journal')
        if(!current())return
        if(cached){
          version=cached.version
          for(const id of cached.deleted??[])deletedSessions.current.add(id)
          restored=true;setHasCache(true)
          setSpots(cached.value.spots);setSessions(cached.value.sessions.filter(s=>!deletedSessions.current.has(s.id)))
          setLoading(false)
        }
      }catch{/* The server still supplies records if local caching is unavailable. */}
      if(durable&&offline){if(current())setLoading(false);return}
      try {
        const foundSpots = await data.listSpots()
        if(durable&&foundSpots.some(spot=>spot.user_id!==user.id))return
        const all = []
        for (let offset = 0; ; offset += 100) {
          const batch = await data.listSessions({ limit: 100, offset, includeConditions: true })
          if (!current()) return
          if(durable&&batch.some(session=>session.user_id!==user.id))return
          all.push(...batch)
          if (batch.length < 100) break
        }
        if (current()) {
          const filtered=all.filter(s=>!deletedSessions.current.has(s.id))
          setSpots(foundSpots);setSessions(filtered)
          if(durable)void cacheJournal(user.id,{version,snapshot:{spots:foundSpots,sessions:filtered.slice(0,150)}}).then(written=>{
            if(current()&&written)setHasCache(true)
          }).catch(()=>{})
        }
      } catch(e) { if (current()) setLoadError(restored?'서버에 연결하지 못해 기기에 저장된 기록을 표시합니다.':'기존 기록을 불러오지 못했습니다. 새 기록은 기기에 저장할 수 있습니다.') }
      finally { if (current()) setLoading(false) }
    }
    load()
    return () => { active = false }
  }, [revision,user.id,data,offline])
  const nickname = [user.user_metadata?.nickname, user.user_metadata?.preferred_username, user.user_metadata?.name, user.user_metadata?.full_name].find(n => typeof n === 'string' && n.trim()) || '서퍼'
  function navigate(next) { setCloudDraft(null);setLocalDraft(null);setRecovery(null);setEditSnapshot(null);setRoute({page:next}); setError('') }
  function openDraft(draft) {
    setLocalDraft(null);setCloudDraft(draft)
    setRoute({page:'add'});setError('')
  }
  function openLocal(draft) {setCloudDraft(null);setLocalDraft(draft);setRoute({page:'add'});setError('')}
  function closeForm() {setLocalRevision(value=>value+1);navigate('journal')}
  function open(s) { journalScroll.remember(s.id);setRecovery(null);setEditSnapshot(null);setRoute({page:'detail',sessionId:s.id});setError('') }
  function returnToCalendar() { journalScroll.restore(); setView('calendar'); navigate('journal') }
  function saved(s,{navigate:openSaved=true,equipment,replayed,deleted,cloud}={}) {
    if(cloud){setCloudRevision(x=>x+1);return}
    if(deleted){
      deletedSessions.current.add(deleted);loadGeneration.current++
      setSessions(old=>old.filter(row=>row.id!==deleted));setRevision(x=>x+1)
      if(durable)void cacheJournal(user.id,{deleted}).catch(()=>{})
      return
    }
    if(deletedSessions.current.has(s.id))return
    if(durable)void cacheJournal(user.id,{saved:s}).catch(()=>setError('서버에 저장했지만 기기 목록은 갱신하지 못했습니다.'))
    if(equipment)syncJournalEquipment?.(equipment,replayed)
    loadGeneration.current++
    setSpots(old=>[...old.filter(spot=>spot.id!==s.spot.id),s.spot])
    setSessions(old => old.some(row=>row.id===s.id&&row.revision>s.revision) ? old :
      [s, ...old.filter(x => x.id !== s.id)].sort((a,b) => Date.parse(b.started_at) - Date.parse(a.started_at)))
    setRevision(x=>x+1)
    if(!openSaved)return
    setDate(sessionParts(s).date); setMonth(sessionParts(s).date.slice(0,7))
    setRoute({page:'detail',sessionId:s.id},{replace:true}); setError('')
  }
  async function remove() {
    if(removing.current || !selected || offline || loadError)return
    if (!window.confirm('이 서핑 기록을 삭제할까요? 삭제한 기록은 복구할 수 없습니다.')) return
    removing.current=true;setBusy(true); setError('')
    try {
      await data.deleteSession(selected.id,user.id,selected.revision)
      deletedSessions.current.add(selected.id);loadGeneration.current++
      if(durable)void cacheJournal(user.id,{deleted:selected.id}).catch(()=>setError('서버에서 삭제했지만 기기 목록은 갱신하지 못했습니다.'))
      setSessions(old => old.filter(s => s.id !== selected.id));setRevision(x=>x+1);navigate('journal')
    }
    catch(e) { setError(mutationMessage(e,'delete')) }
    finally { removing.current=false;setBusy(false) }
  }
  async function startEdit(row,conflict=null) {
    if(!row||offline||busy)return
    if(!durable){setPage('edit');return}
    setBusy(true);setError('')
    try {
      const snapshot=await getJournalSnapshot(row.id,user.id)
      setEditSnapshot(snapshot);setRecovery(conflict)
      if(conflict){
        setSessions(old=>[snapshot,...old.filter(s=>s.id!==snapshot.id)])
        setRoute({page:'detail',sessionId:snapshot.id})
      }else setRoute({page:'edit',sessionId:snapshot.id})
    }catch{setError('최신 기록을 열지 못했습니다. 보관한 입력은 변경되지 않았습니다.')}
    finally{setBusy(false)}
  }
  async function logout() {
    setBusy(true); setError('')
    try {
      let pending=queue.rows.length
      if(durable)try {pending=(await listLocal(user.id,'queue')).length}catch{pending=-1}
      if(pending!==0&&!window.confirm('동기화되지 않은 기록이 기기에 남아 있을 수 있습니다. 로그아웃해도 기록은 지워지지 않고, 같은 계정으로 돌아와야 확인할 수 있습니다. 로그아웃할까요?'))return
      await signOut()
    } catch { setError('로그아웃하지 못했습니다. 다시 시도해 주세요.') } finally { setBusy(false) }
  }
  const recordState=recordRouteState(page,loading&&!selected,selected?'':loadError,selected)
  const visible = sessions.filter(s => !activeFilter || s.spot_id === activeFilter)
  const boards = boardNames(sessions)
  const listed = view==='list'?listJournalSessions(sessions,activeFilter,boardFilter,sort):[]
  const daily = visible.filter(s => calendarDate(s) === date)
  function move(delta) { const next = shiftMonth(month, delta); setMonth(next); setDate(next + '-01') }
  return <div className="journal-shell">
    <JournalHeader/>
    <nav className="journal-nav" aria-label="메인 메뉴">{[['journal','캘린더'],['recommendations','파도 예보'],['account','마이페이지']].map(([key,label]) => <button key={key} disabled={busy} aria-current={(page === key || key==='account' && ['statistics','preferences','equipment','notes'].includes(page)) ? 'page' : undefined} onClick={() => navigate(key)}>{label}</button>)}</nav>
    <main className="journal-content">
      {durable&&<JournalDeviceStatus queue={queue} offlineIdentity={offlineIdentity} ready={installReady}
        onReview={row=>startEdit({id:row.request.args.p_session_id},row)}/>}
      {offline&&hasCache&&<p className="condition-note">기기에 저장된 최근 기록을 표시합니다 (최대 150개).</p>}
      {loadError && !['account','preferences','equipment','notes','recommendations'].includes(page) && <div className="form-message error" role="alert">{loadError}<button onClick={() => setRevision(x => x + 1)}>다시 불러오기</button></div>}
      {error && <div className="form-message error" role="alert">{error}{page === 'journal' && <button onClick={() => setRevision(x => x + 1)}>다시 불러오기</button>}</div>}
      <Suspense fallback={<p role="status">화면 불러오는 중...</p>}>
      {(notesVisited||page==='notes') && <div hidden={page!=='notes'}><SurfNotes key={user.id} userId={user.id}/></div>}
      {page==='notes' ? null : recordState==='loading' ? <p role="status">기록 불러오는 중...</p> : recordState==='error' ? <p>기록을 확인한 뒤 다시 시도해 주세요.</p> : recordState==='missing' ? <p role="alert">기록을 찾을 수 없습니다. 캘린더에서 다른 기록을 선택해 주세요.</p> : page === 'account' ? <MyPage nickname={nickname} busy={busy} onStatistics={()=>navigate('statistics')} onEquipment={()=>navigate('equipment')} onNotes={()=>navigate('notes')} onSettings={()=>navigate('preferences')} onLogout={logout}/> :
      page === 'preferences' ? <PreferencesPage userId={user.id} onDeleted={completeAccountDeletion}/> :
      page === 'equipment' ? <EquipmentManager/> :
      page === 'recommendations' ? <Suspense fallback={<p role="status">예보 화면 불러오는 중...</p>}><Recommendations sessions={sessions} spots={spots} userId={user.id} client={forecastClient} loading={loading} error={loadError} offline={offline} onOpenSession={id=>{const session=sessions.find(s=>s.id===id && s.user_id===user.id);if(session)open(session)}}/></Suspense> :
      page === 'statistics' ? <Statistics sessions={sessions} spots={spots} loading={loading} error={loadError}/> :
      page === 'add' || page === 'edit' ? <SessionForm key={page==='edit'?selected.id:localDraft?.id??cloudDraft?.id??'new'} userId={user.id} session={page === 'edit' ? (editSnapshot?.id===selected.id?editSnapshot:selected) : null} cloudDraft={page==='add'?cloudDraft:null} localDraft={localDraft} recovery={page==='edit'&&editSnapshot?.id===selected.id?recovery:null} spots={spots} initialDate={date} onSaved={saved} onCancel={closeForm} onQueued={page==='edit'?()=>{setEditSnapshot(null);setRecovery(null);setPage('detail')}:closeForm} persist={data.persist} submitLocal={durable?queue.submit:undefined} offline={offline||(page==='edit'&&!!loadError)} conditionApi={data.conditions} spotSearch={data.spotSearch}/> :
      page === 'detail' && selected ? <>
        {recovery&&editSnapshot?.id===selected.id&&<div className="form-message"><p>아래는 서버의 최신 기록입니다. 보관한 입력을 불러와도 자동 저장되지 않습니다.</p>
          <button type="button" disabled={offline||busy} onClick={()=>setPage('edit')}>보관한 입력 불러오기</button></div>}
        <SessionDetail session={recovery&&editSnapshot?.id===selected.id?editSnapshot:selected} busy={busy} readOnly={offline||!!loadError} onEdit={()=>startEdit(selected)} onDelete={remove} onReturn={returnToCalendar}/>
      </> :
      <section><div className="toolbar"><h2>서핑 기록</h2><div className="segments" aria-label="보기">{[['calendar','캘린더'],['list','목록']].map(([key,label]) => <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}</div></div>
        {durable&&<LocalDraftList owner={user.id} revision={localRevision} onOpen={openLocal}/>}
        {!offline&&<CloudDraftList userId={user.id} onOpen={openDraft} revision={cloudRevision}/>}
        {(view==='list'||(loading&&!hasCache))&&<button type="button" onClick={()=>navigate('add')}><Icon name="plus"/>기록 추가</button>}
        {view==='list' ? <JournalFilters spots={recorded} boards={boards} spot={activeFilter} board={boardFilter} sort={sort} onSpot={setFilter} onBoard={setBoardFilter} onSort={setSort}/> :
          <SpotFilter spots={recorded} value={activeFilter} onChange={setFilter}/>}
        {loading&&!hasCache ? <p role="status">기록 불러오는 중...</p> : view === 'list' ? <Rows sessions={listed} open={open} /> : <>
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
