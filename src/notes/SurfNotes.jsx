import {useEffect,useRef,useState} from 'react'
import * as services from '../services/surfNotes'
import NoteActions from './NoteActions'
import {noteCategories,noteContent,noteError,sortNotes,visibleNotes,withoutDeletedNotes} from './noteModel'
import './notes.css'

const sections=[
  {category:'goal',description:'앞으로 이루고 싶은 서핑 목표를 기록해요.',placeholder:'예: 컷백 성공하기',inputLabel:'새 달성 목표',addLabel:'목표 추가',empty:'아직 등록한 목표가 없습니다.'},
  {category:'practice',description:'받은 피드백과 다음 서핑에서 신경 쓸 점을 기록해요.',placeholder:'예: 테이크오프 후 시선 먼저 돌리기',inputLabel:'새 연습 포인트',addLabel:'메모 추가',empty:'아직 작성한 메모가 없습니다.'},
]
function deleteError(error) {
  if(['NOTE_DELETE_UNCONFIRMED','PGRST116'].includes(error?.code))
    return '노트가 삭제되었는지 확인하지 못했습니다. 화면을 새로고침해 확인해 주세요.'
  if(['UNAUTHENTICATED','AUTH_CHANGED','NOT_CONFIGURED','42501','42P01','PGRST205'].includes(error?.code))return noteError(error)
  return '노트를 삭제하지 못했습니다. 연결을 확인한 뒤 다시 시도해 주세요.'
}

export function NoteList({rows,busy,edit,error,bindFocus=()=>()=>{},onEdit,onEditChange,onCancel,onSave,onComplete,onDelete}) {
  return <ul className="note-list" aria-busy={busy}>{rows.map(row=><li key={row.id} className={'surf-note'+(row.category==='goal'?' goal-note':'')+(row.is_completed?' completed':'')}>
    <span className="note-status"><span className="sr-only">{row.is_completed?(row.category==='goal'?'달성됨':'완료됨'):'진행 중'}</span></span>
    {edit?.id===row.id ? <form onSubmit={onSave}>
      <label>내용 수정<textarea id={'note-content-'+row.id} ref={bindFocus('edit-'+row.id)} value={edit.content} rows={3} disabled={busy} onChange={e=>onEditChange(e.target.value)} aria-invalid={error?.target===row.id || undefined} aria-describedby={error?.target===row.id?'note-error-'+row.category:undefined}/></label>
      <div className="actions"><button type="button" disabled={busy} onClick={onCancel}>취소</button><button className="save" disabled={busy}>{busy?'저장 중...':'수정 저장'}</button></div>
    </form> : <p id={'note-content-'+row.id} className="note-content">{row.content}</p>}
      <button className="note-completion" type="button" disabled={busy} onClick={()=>onComplete(row)}
        aria-label={row.is_completed?(row.category==='goal'?'다시 진행':'다시 연습'):(row.category==='goal'?'달성 완료':'연습 완료')} aria-describedby={'note-content-'+row.id}>
        {row.is_completed?(row.category==='goal'?'다시 진행':'다시 연습'):'완료'}
      </button>
      <NoteActions row={row} busy={busy} editing={!!edit} bindFocus={bindFocus} onEdit={onEdit} onDelete={onDelete}/>
  </li>)}</ul>
}
export default function SurfNotes({userId,api=services}) {
  return <OwnedSurfNotes key={userId} userId={userId} api={api}/>
}

function OwnedSurfNotes({userId,api}) {
  const [rows,setRows]=useState([])
  const [drafts,setDrafts]=useState({goal:'',practice:''}),[edit,setEdit]=useState(null)
  const [creating,setCreating]=useState({goal:false,practice:false}),[showCompleted,setShowCompleted]=useState({goal:false,practice:false})
  const [loading,setLoading]=useState(true),[loadError,setLoadError]=useState(''),[error,setError]=useState(null),[notice,setNotice]=useState(null)
  const [busy,setBusy]=useState(false),[revision,setRevision]=useState(0),[focusKey,setFocusKey]=useState(null)
  const pending=useRef(false),alive=useRef(false),focusNodes=useRef({})
  const deletedIds=useRef(new Set())
  const bindFocus=key=>node=>{if(node)focusNodes.current[key]=node;else delete focusNodes.current[key]}
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[])
  useEffect(()=>{
    if(busy || !focusKey)return
    const node=focusNodes.current[focusKey]
    // A completed request must not steal focus after navigating away.
    if(node?.getClientRects().length)node.focus()
    setFocusKey(null)
  },[busy,focusKey])
  useEffect(()=>{
    let current=true;setLoading(true);setLoadError('')
    api.listNotes(userId).then(data=>{if(current)setRows(()=>withoutDeletedNotes(data,deletedIds.current))},e=>{if(current)setLoadError(noteError(e))}).finally(()=>{if(current)setLoading(false)})
    return()=>{current=false}
  },[api,userId,revision])
  async function run(action,message,category,target='new',describeError=noteError) {
    if(pending.current)return
    pending.current=true;setBusy(true);setError(null);setNotice(null)
    try {await action();if(alive.current)setNotice({category,message})}
    catch(e){if(alive.current)setError({category,target,message:describeError(e)})}
    finally {pending.current=false;if(alive.current)setBusy(false)}
  }
  function validate(content,category,target='new') {
    try {noteContent(content);return true}catch(e){
      setNotice(null);setError({category,target,message:e.message})
      setFocusKey(target==='new'?'new-'+category:'edit-'+target)
      return false
    }
  }
  function create(e,category) {
    e.preventDefault()
    if(pending.current)return
    const content=drafts[category]
    if(!validate(content,category))return
    run(async()=>{
      const row=await api.createNote(userId,{category,content,is_completed:false})
      if(alive.current){setRows(old=>[row,...old.filter(n=>n.id!==row.id)]);setDrafts(old=>({...old,[category]:''}));setCreating(old=>({...old,[category]:false}));setFocusKey('add-'+category)}
    },category==='goal'?'목표를 추가했습니다.':'메모를 추가했습니다.',category)
  }
  function saveEdit(e) {
    e.preventDefault()
    if(pending.current || !edit || !validate(edit.content,edit.category,edit.id))return
    const current=edit
    run(async()=>{
      const row=await api.updateNote(userId,current.id,{content:current.content})
      if(alive.current){setRows(old=>old.map(n=>n.id===row.id?row:n));setEdit(null);setFocusKey(row.is_completed&&!showCompleted[row.category]?'visibility-'+row.category:'button-'+row.id)}
    },'내용을 수정했습니다.',current.category,current.id)
  }
  function complete(row) {
    run(async()=>{
      const saved=await api.updateNote(userId,row.id,{is_completed:!row.is_completed})
      if(alive.current){setRows(old=>old.map(n=>n.id===saved.id?saved:n));setFocusKey(edit?.id===row.id?'edit-'+row.id:'visibility-'+row.category)}
    },row.category==='goal'
      ? (row.is_completed?'목표를 다시 진행합니다.':'목표를 완료했습니다.')
      : (row.is_completed?'메모를 다시 연습합니다.':'연습을 완료했습니다.'),row.category,row.id)
  }
  function remove(row) {
    if(pending.current || !window.confirm('이 노트를 삭제할까요? 삭제한 노트는 복구할 수 없습니다.'))return
    run(async()=>{
      const deleted=await api.deleteNote(userId,row.id)
      if(deleted?.id!==row.id)throw Object.assign(new Error('Delete not confirmed'),{code:'NOTE_DELETE_UNCONFIRMED'})
      if(alive.current){
        deletedIds.current.add(row.id)
        setRows(old=>withoutDeletedNotes(old,deletedIds.current))
        setEdit(old=>old?.id===row.id?null:old)
        setFocusKey('add-'+row.category)
      }
    },'노트를 삭제했습니다.',row.category,row.id,deleteError)
  }
  return <section className="surf-notes"><h2>나의 서핑 노트</h2>
    <p className="notes-introduction">서핑하면서 배운 점과 앞으로 해보고 싶은 것들을 기록해요.</p>
    {loading && <p role="status">노트 불러오는 중...</p>}
    {loadError && <div role="alert"><p>{loadError}</p><button type="button" onClick={()=>setRevision(n=>n+1)}>다시 불러오기</button></div>}
    <p className="sr-only" role="status" aria-live="polite">{busy?'저장 중...':notice?.message||''}</p>
    <div className="note-sections">
    {sections.map(({category,description,placeholder,inputLabel,addLabel,empty})=>{
      const all=sortNotes(rows,category),visible=visibleNotes(all,showCompleted[category],edit?.id),completed=all.filter(row=>row.is_completed).length,sectionError=error?.category===category?error:null
      return <section key={category} className="note-section" aria-labelledby={'note-heading-'+category}>
        <div className="note-section-heading">
          <h3 id={'note-heading-'+category}>{noteCategories[category]}</h3>
          <button className="note-add" ref={bindFocus('add-'+category)} type="button" disabled={busy||loading||!!loadError} aria-label={addLabel} aria-expanded={creating[category]} aria-controls={creating[category]?'note-create-'+category:undefined}
            onClick={()=>{setCreating(old=>({...old,[category]:true}));setFocusKey('new-'+category)}}>+ 추가</button>
        </div>
        <p id={'note-description-'+category} className="sr-only">{description}</p>
        <div className="note-section-controls">
          <label className="completed-visibility"><input ref={bindFocus('visibility-'+category)} type="checkbox" disabled={busy} checked={showCompleted[category]} onChange={e=>setShowCompleted(old=>({...old,[category]:e.target.checked}))} aria-label={noteCategories[category]+' 완료된 항목 보기'}/>완료된 항목 보기 ({completed})</label>
        </div>
        {creating[category] && <form id={'note-create-'+category} className="note-create" onSubmit={e=>create(e,category)} aria-busy={busy}>
          <label><span className="sr-only">{inputLabel}</span><textarea ref={bindFocus('new-'+category)} rows={3} placeholder={placeholder} value={drafts[category]} disabled={busy} onChange={e=>setDrafts(old=>({...old,[category]:e.target.value}))}
            aria-invalid={sectionError?.target==='new'||undefined} aria-describedby={'note-description-'+category+' note-length-'+category+(sectionError?.target==='new'?' note-error-'+category:'')}/></label>
          <div className="note-form-actions"><small id={'note-length-'+category}>{[...drafts[category]].length.toLocaleString('ko-KR')} / 4,000자</small><div className="actions">
            <button type="button" disabled={busy} onClick={()=>{setCreating(old=>({...old,[category]:false}));setDrafts(old=>({...old,[category]:''}));setError(null);setFocusKey('add-'+category)}}>취소</button>
            <button className="save" disabled={busy||loading||!!loadError}>{busy?'저장 중...':'저장'}</button>
          </div></div>
        </form>}
        {sectionError && <p id={'note-error-'+category} role="alert" className="form-message error">{sectionError.message}</p>}
        {!loading && !loadError && (visible.length ? <NoteList rows={visible} busy={busy} edit={edit} error={sectionError} bindFocus={bindFocus}
          onEdit={row=>{setEdit({id:row.id,category:row.category,content:row.content});setError(null);setFocusKey('edit-'+row.id)}}
          onEditChange={content=>setEdit(old=>({...old,content}))} onCancel={()=>{setFocusKey(all.find(row=>row.id===edit.id)?.is_completed&&!showCompleted[category]?'visibility-'+category:'button-'+edit.id);setEdit(null);setError(null)}} onSave={saveEdit} onComplete={complete} onDelete={remove}/> : <p className="empty">{completed?'진행 중인 항목이 없습니다.':empty}</p>)}
      </section>
    })}
    </div>
  </section>
}
