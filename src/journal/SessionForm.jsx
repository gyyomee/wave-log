import { useEffect, useRef, useState } from 'react'
import { ratings } from './dates'
import { sessionParts, sessionTimezone, spotTimezone, sameTimezone } from '../lib/timezones'
import { resolveTimezone } from '../services/locationTimezone'
import {spotGuidance} from './spotGuidance'
import SpotInput from './SpotInput'
import RatingInput from './RatingInput'
import { cleanName, ratingValue } from './suggestions'
import { initialRatings, validLocation } from './conditionModel'
import { useConditions } from './useConditions'
import ConditionsEditor from './ConditionsEditor'
import { conditionPayload } from '../services/sessionConditions'
import TimeInput from './TimeInput'
import {journalWriteRejected,saveAtomicJournal,stageJournalSpot} from '../services/atomicJournal'
import {mutationMessage} from '../services/dataAccess'
import {readJournalDraft,keepJournalDraft,clearJournalDraft} from './journalDraft'
import { useEquipment } from '../equipment/EquipmentContext'
import EquipmentInput from '../equipment/EquipmentInput'
import { journalEquipmentName } from '../equipment/equipmentModel'
import { equipmentName } from '../services/equipment'
import { sessionTimes } from './sessionTimes'
import {saveCloudDraft,cloudDraftError} from '../services/cloudJournalDrafts'
import {editableDraftEnvironment,remainingDraftTime} from './cloudDraftModel'
import {useLocalDraft} from '../offline/useLocalDraft'
import {requestDurability} from '../offline/store'

export default function SessionForm({ userId,session,cloudDraft,localDraft,recovery,spots,onSaved,onCancel,onQueued=onCancel,initialDate,persist=saveAtomicJournal,submitLocal,offline=false,conditionApi,spotSearch }) {
  const [baseSession]=useState(session)
  session=baseSession
  const [initial]=useState(()=>{
    if(!userId || submitLocal)return {}
    try {return {pending:readJournalDraft(userId,session?.id)}}catch{return {blocked:true}}
  })
  const [pending,setPending]=useState(initial.pending??null)
  const [cloud,setCloud]=useState(()=>initial.pending
    ?(initial.pending.args.p_draft_id?{id:initial.pending.args.p_draft_id,revision:initial.pending.args.p_draft_revision}:null)
    :cloudDraft??localDraft?.value.cloud)
  const [draftMessage,setDraftMessage]=useState(''),[draftBlocked,setDraftBlocked]=useState(!!localDraft?.value.cloudPending)
  const [,setTick]=useState(0)
  useEffect(()=>{
    if(!cloud?.server_now)return
    const timer=setInterval(()=>setTick(value=>value+1),15_000)
    return()=>clearInterval(timer)
  },[cloud])
  const expired=!!cloud?.server_now&&!remainingDraftTime(cloud.expires_at,cloud.server_now,performance.now()-cloud.receivedAt)
  const resumed=recovery?.request.draft??initial.pending?.draft??localDraft?.value??cloudDraft?.payload
  const historical=session ? {...session,spot:session.spot || spots.find(s=>s.id===session.spot_id)} : null
  const start = session ? sessionParts(historical) : { date: initialDate, time: '09:00' }
  const end = session ? sessionParts(historical,true) : { date: initialDate, time: '10:00' }
  const [form, setForm] = useState(resumed?.form??{ spot_id: session?.spot_id || '', date: start.date, start: start.time, end: end.time, board_name: session?.board_name || '', notes: session?.notes || '', ...initialRatings(session, Object.keys(ratings)) })
  const [name, setName] = useState(resumed?.name??(session?.spot?.name || spots.find(s => s.id === session?.spot_id)?.name || ''))
  const [busy, setBusy] = useState(false)
  const [place, setPlace] = useState(resumed?.place??null)
  const [searchMode,setSearchMode]=useState(resumed?.searchMode??'kakao')
  const [unresolvedName,setUnresolvedName]=useState(!!resumed?.requiresLocation)
  const [locating,setLocating]=useState(false)
  const selectionTicket=useRef(0)
  const [error, setError] = useState(initial.blocked?'이 브라우저에서 저장을 복구할 수 없습니다. 사이트 저장소를 확인해 주세요.':'')
  const alive=useRef(true)
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
  const saving = useRef(false)
  const equipment=useEquipment()
  const selectedSpot = place || spots.find(s => s.id === form.spot_id) || (form.spot_id===historical?.spot_id ? historical.spot : null)
  const requiresLocation=(!selectedSpot && (offline || unresolvedName)) || (offline && !spotTimezone(selectedSpot))
  const timezone=session ? sessionTimezone(historical) : spotTimezone(selectedSpot) || (!requiresLocation && !form.spot_id && searchMode==='kakao' ? 'Asia/Seoul' : null)
  const locationGuidance=spotGuidance({spot:selectedSpot,name,mode:searchMode,locating})
  const times=sessionTimes(form.date,form.start,form.end,historical,timezone)
  const startedAt = times.started_at
  const endedAt = times.ended_at
  const conditions = useConditions(session, selectedSpot, startedAt, endedAt,timezone,resumed?.environment,conditionApi,offline)
  const durable=!!submitLocal&&!session
  const payload={form,name,place,searchMode,requiresLocation:unresolvedName,environment:editableDraftEnvironment(conditions.state,conditions.intent)}
  const draftValue={...payload,
    ...(draftBlocked&&!cloud?{cloudPending:true}:{}),
    cloud:cloud?{id:cloud.id,revision:cloud.revision}:null}
  const local=useLocalDraft({owner:userId,existing:localDraft,ready:durable&&conditions.ready,value:draftValue,
    onError:()=>setError('기기에 임시저장하지 못했습니다. 입력을 닫기 전에 저장 공간과 다른 탭의 변경을 확인해 주세요.')})
  async function keepLocal() {
    setError('');setDraftMessage('')
    try {
      const stored=await local.flush(true)
      setDraftMessage(stored?'기기에 임시저장했습니다.':'임시저장할 항목을 입력해 주세요.')
      if(stored)void requestDurability()
    }
    catch {setError('기기에 임시저장하지 못했습니다. 저장 공간과 다른 탭의 변경을 확인해 주세요.')}
  }
  async function cancel() {
    if(durable)try {await local.flush()}catch{
      setError('기기에 임시저장하지 못했습니다. 입력을 유지하거나 복사해 주세요.')
      return
    }
    onCancel()
  }
  const change = e => setForm(f => ({ ...f, [e.target.name]: e.target.value }))
  async function saveDraft(){
    if(saving.current||pending||draftBlocked||expired)return
    saving.current=true;setBusy(true);setError('');setDraftMessage('')
    try{
      if(durable&&!cloud){
        const request={type:'cloud-create',args:{p_creation_id:crypto.randomUUID(),p_payload:payload},draft:payload}
        try {await local.submit((id,rev)=>submitLocal(request,id,rev))}
        catch {return setError('기기에 저장하지 못해 클라우드에 보내지 않았습니다.')}
        if(alive.current)onCancel()
        return
      }
      setCloud(await saveCloudDraft(userId,cloud,payload))
      setDraftMessage('임시저장했습니다.')
    }catch(e){
      setError(cloudDraftError(e))
      if(!cloud&&!journalWriteRejected(e)||['PWL04','PWL05'].includes(e.code))setDraftBlocked(true)
    }finally{saving.current=false;setBusy(false)}
  }
  async function chooseLocation(spot) {
    const ticket=++selectionTicket.current
    const existing=spot.external ? spots.find(s=>s.id===form.spot_id) : null
    if(existing && !window.confirm(existing.name+'의 위치를 선택한 위치로 변경할까요? 과거 기록의 시간대는 바꾸지 않습니다.')) return
    setLocating(true);setError('')
    try {
      const zone=await resolveTimezone(spot)
      if(ticket!==selectionTicket.current)return
      if(session && !sameTimezone(sessionTimezone(historical),zone))throw new Error('기존 기록과 시간대가 다른 스팟입니다. 과거 기록의 날짜를 변경하지 않도록 이 변경은 저장할 수 없습니다.')
      setUnresolvedName(false)
      if(spot.external){setPlace({...spot,timezone:zone,name:existing?.name || spot.name});setName(existing?.name || spot.name)}
      else {setPlace(spot.timezone===zone ? null : {...spot,timezone:zone});setName(spot.name);setForm(f=>({...f,spot_id:spot.id}))}
    }catch(e){if(ticket===selectionTicket.current)setError(e.message);throw e}
    finally{if(ticket===selectionTicket.current)setLocating(false)}
  }
  async function send(request) {
    let saved
    try {saved=await persist(userId,request.args)}
    catch(e){
      if(journalWriteRejected(e)){
        try {clearJournalDraft(userId,session?.id,request.args.p_request_id);setPending(null)}catch{/* Keep the recovery request if storage fails. */}
        setError(['PWL04','PWL05'].includes(e.code)?cloudDraftError(e):mutationMessage(e,'save'))
        if(['PWL04','PWL05'].includes(e.code))setDraftBlocked(true)
      }else setError('저장 결과를 확인하지 못했습니다. 같은 저장 요청을 다시 확인해 주세요.')
      return
    }
    try {clearJournalDraft(userId,session?.id,request.args.p_request_id)}catch{/* A retained request can safely be replayed. */}
    equipment.syncJournalEquipment?.(saved.equipment,saved.replayed)
    onSaved(saved.session,{navigate:alive.current})
  }
  async function save(e) {
    e.preventDefault()
    if(saving.current || initial.blocked || (session&&offline)) return
    if(pending){
      saving.current=true;setBusy(true);setError('')
      try {await send(pending)}finally{saving.current=false;setBusy(false)}
      return
    }
    if(expired||draftBlocked)return
    if(submitLocal&&session&&!Number.isInteger(session.revision))return setError(mutationMessage({code:'PWL07'},'save'))
    if(locating || !conditions.ready || (!durable && conditions.loading)) return
    setError('')
    if(!timezone)return setError('스팟의 시간대를 먼저 확인해 주세요.')
    const {started_at,ended_at}=times
    if (times.error) return setError(times.error)
    if (!conditions.ranges.length) return setError('세션은 최대 31일까지 입력할 수 있습니다.')
    if (!cleanName(name)) return setError('스팟 이름을 입력해 주세요.')
    setBusy(true)
    saving.current=true
    try {
      if(!form.spot_id && !place) {
        const exact=spots.filter(s=>cleanName(s.name).toLowerCase()===cleanName(name).toLowerCase())
        if(exact.some(s=>!sameTimezone(spotTimezone(s),timezone)))return setError('기존 스팟을 목록에서 선택해 현지 시간대를 확인해 주세요.')
      }
      const board=journalEquipmentName(form.board_name,session?.board_name,equipment.items,'surfboard')
      const wetsuit=journalEquipmentName(conditions.state.wetsuit,conditions.originalWetsuit,equipment.items,'wetsuit')
      const registration={board:session && board===session.board_name ? null : board,wetsuit:session && wetsuit===conditions.originalWetsuit ? null : wetsuit}
      for(const name of Object.values(registration)) if(name) equipmentName(name)
      if(!durable && (registration.board || registration.wetsuit) && (equipment.loading || equipment.error))return setError('장비 목록을 먼저 불러와 주세요.')
      const {spotId:spot_id,change:spotChange}=await stageJournalSpot(spots,form.spot_id,name,place,
        searchMode==='kakao'?{country:'KR',country_code:'KR',timezone:'Asia/Seoul'}:{timezone})
      const record = { spot_id, started_at, ended_at, session_timezone:timezone, board_name: board, notes: form.notes.trim() || null, ...Object.fromEntries(Object.keys(ratings).map(k => [k, ratingValue(form[k])])) }
      const requestId=crypto.randomUUID()
      const request={args:{p_request_id:requestId,p_session_id:session?.id??cloud?.id??requestId,p_create:!session,
        ...(submitLocal&&session?{p_expected_revision:session.revision}:{}),
        ...(cloud?{p_draft_id:cloud.id,p_draft_revision:cloud.revision}:{}),
        p_session:record,p_conditions:conditionPayload({...conditions.state,wetsuit,_timezone:timezone},conditions.intent),
        p_spot:spotChange,p_board:registration.board,p_wetsuit:registration.wetsuit},
        ...(recovery?{replaces:recovery.id}:{}),
        draft:{form,name,place,searchMode,requiresLocation:unresolvedName,
          environment:{state:conditions.state,intent:conditions.intent,originalWetsuit:conditions.originalWetsuit}}}
      if(submitLocal){
        try {
          if(durable)await local.submit((id,revision)=>submitLocal(request,id,revision))
          else await submitLocal(request)
          if(alive.current)onQueued()
        }
        catch {setError('기기에 저장하지 못해 요청을 보내지 않았습니다. 저장 공간과 임시저장 상태를 확인해 주세요.')}
        return
      }
      try {keepJournalDraft(userId,session?.id,request)}catch{
        setError('저장 요청을 보관할 수 없어 전송하지 않았습니다. 사이트 저장소를 확인해 주세요.');return
      }
      setPending(request)
      await send(request)
    } catch (e) { setError(e.code?mutationMessage(e,'save'):e.message) }
    finally { saving.current=false; setBusy(false) }
  }
  return <section><h2>{session ? '기록 수정' : '새 서핑 기록'}</h2>
    {recovery&&<p role="status">보관한 입력입니다. 메모와 환경값을 포함한 이전 입력을 검토하고, 현재 기록에 반영할 내용으로 수정한 뒤 저장하세요.</p>}
    <form className="journal-form" onSubmit={save} onChange={()=>setDraftMessage('')}>
      <fieldset disabled={busy || !!pending || expired || draftBlocked || !conditions.ready || (!!submitLocal&&!!session&&offline)}>
        <SpotInput spots={spots} value={name} selectedSpot={selectedSpot} search={spotSearch} offline={offline} initialProvider={searchMode} onModeChange={setSearchMode} locationValid={validLocation(selectedSpot)} onChange={value => { selectionTicket.current++;setLocating(false);setName(value);if(offline)setUnresolvedName(!!value.trim());setPlace(null);setForm(f=>({...f,spot_id:''})) }} onSelect={chooseLocation}/>
        {locating && <p role="status">현지 시간대 확인 중...</p>}
        {timezone ? <small>{selectedSpot?.country_name || selectedSpot?.country_code || selectedSpot?.country || ''} · {timezone} 현지 시각</small> : session ? <p role="alert">시간대 미확인: 기존 시각은 UTC 원본으로 표시합니다. 위치를 확인해 주세요.</p> : null}
        {place && <small>선택한 위치: {place.name} · {place.region}</small>}
        {locationGuidance && <small role="status">{locationGuidance}</small>}
        {session?<p className="session-date">{form.date}</p>:<label>서핑 날짜<input type="date" name="date" value={form.date} required onChange={change}/></label>}
        {requiresLocation&&<p role="status">이 스팟은 현지 시간대 확인이 필요합니다. 기기에 임시저장한 뒤 연결되면 위치를 선택해 주세요.</p>}
        <div className="form-grid">
          <label>시작 시간<TimeInput name="start" required value={form.start} onChange={change} /></label>
          <label>종료 시간{times.overnight && <span className="overnight">{times.nextDay ? '익일 · ' : '종료 · '}{times.endDate}</span>}<TimeInput name="end" required value={form.end} onChange={change} /></label>
        </div>
        {times.error && timezone && <p role="alert">{times.error}</p>}
        <EquipmentInput label="서핑보드" type="surfboard" items={equipment.items} value={form.board_name} onChange={value=>setForm(f=>({...f,board_name:value}))}/>
        <EquipmentInput label="서핑 슈트" type="wetsuit" items={equipment.items} value={conditions.state.wetsuit || ''} onChange={value=>conditions.setState(old=>({...old,wetsuit:value}))}/>
        {equipment.loading && <p role="status">장비 불러오는 중...</p>}
        {equipment.error && <div role="alert">{equipment.error}<button type="button" onClick={equipment.reload}>다시 불러오기</button></div>}
        <div className="form-grid">{Object.entries(ratings).map(([key, label]) => <RatingInput key={key} label={label} value={form[key]} crowd={key === 'crowd_level'} onChange={value => { setForm(f => ({ ...f, [key]: value })); conditions.setIntent(old => ({ ...old, [key]: 'modified' })) }} />)}</div>
        <ConditionsEditor data={conditions} />
        <label>메모<textarea name="notes" rows={5} value={form.notes} onChange={change} /></label>
      </fieldset>
      {!conditions.ready && <p role="status">{conditions.loadError || '기존 환경값 확인 중...'}{conditions.loadError && <button type="button" onClick={conditions.reload}>다시 불러오기</button>}</p>}
      {error && <p role="alert" className="form-message error">{error}</p>}
      {draftMessage&&<p role="status">{draftMessage}</p>}
      {draftBlocked&&!cloud&&<p role="alert">클라우드 저장 여부를 확인할 수 없어 중복 저장은 막았습니다. 입력 내용을 복사하고 임시저장 목록에서 확인해 주세요.</p>}
      {session&&offline&&<p role="status">기존 기록의 수정은 인터넷에 연결한 뒤 저장할 수 있습니다.</p>}
      {expired&&!pending&&<p role="alert">임시저장이 만료되었습니다. 임시저장 목록을 다시 확인해 주세요.</p>}
      {pending&&!busy&&<p role="status">확인되지 않은 저장 요청이 있습니다. 같은 요청을 다시 확인할 수 있습니다.</p>}
      <div className="actions"><button disabled={busy} type="button" onClick={cancel}>{pending?'나가기':'취소'}</button>
        {durable&&<button type="button" onClick={keepLocal} disabled={busy||draftBlocked||!conditions.ready}>임시저장</button>}
        {!session&&!pending&&!offline&&<button type="button" onClick={saveDraft} disabled={busy||draftBlocked||expired||locating||!conditions.ready}>{durable?'클라우드에 임시저장':'임시저장'}</button>}
        <button className="save" disabled={busy || initial.blocked || (session&&offline) || (!pending && (locating || expired || draftBlocked || !timezone || !conditions.ready || (!durable && conditions.loading)))}>{busy ? '저장 중...' : pending?'저장 결과 확인':'저장'}</button></div>
    </form>
  </section>
}
