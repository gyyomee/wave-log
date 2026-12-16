import {useEffect,useRef,useState} from 'react'
import {listCloudDrafts,openCloudDraft,deleteCloudDraft,cloudDraftError} from '../services/cloudJournalDrafts'
import {remainingDraftTime} from './cloudDraftModel'

export default function CloudDraftList({userId,onOpen,revision}){
  const [open,setOpen]=useState(false),[data,setData]=useState(null),[error,setError]=useState('')
  const [busy,setBusy]=useState(false),[,setTick]=useState(0)
  const latest=useRef(0),acting=useRef(false)
  async function load(){
    const ticket=++latest.current
    setError('');setData(null)
    try {const result=await listCloudDrafts(userId);if(ticket===latest.current)setData(result)}
    catch(e){if(ticket===latest.current)setError(cloudDraftError(e))}
  }
  useEffect(()=>{
    if(!open)return
    load()
    const timer=setInterval(()=>setTick(value=>value+1),15_000)
    return()=>{latest.current++;clearInterval(timer)}
  },[open,userId,revision])
  async function act(draft,remove=false){
    if(acting.current)return
    if(remove&&!window.confirm('이 임시저장을 삭제할까요?'))return
    acting.current=true;setBusy(true);setError('')
    try {
      if(remove){
        await deleteCloudDraft(userId,draft.id,draft.revision)
        setData(old=>old?{...old,drafts:old.drafts.filter(row=>row.id!==draft.id)}:old)
      }else onOpen(await openCloudDraft(userId,draft.id))
    }catch(e){setError(cloudDraftError(e))}
    finally{acting.current=false;setBusy(false)}
  }
  const visible=data?.drafts.map(row=>[row,remainingDraftTime(row.expires_at,data.server_now,performance.now()-data.receivedAt)])
    .filter(([,remaining])=>remaining)??[]
  return <details className="journal-drafts" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>임시저장 목록</summary>
    {open&&<>
      <p className="condition-note">임시저장은 마지막 수정일로부터 7일간 보관됩니다.</p>
      {!data&&!error&&<p role="status">임시저장을 불러오는 중...</p>}
      {error&&<p role="alert">{error} <button type="button" disabled={busy} onClick={load}>다시 불러오기</button></p>}
      {!!visible.length&&<ul>{visible.map(([row,remaining])=><li key={row.id}>
        <button type="button" disabled={busy} onClick={()=>act(row)}>{row.name||'이름 없는 서핑 기록'}{row.date?' · '+row.date:''}</button>
        <small>{remaining}</small>
        <button type="button" disabled={busy} aria-label={(row.name||'이름 없는 기록')+' 임시저장 삭제'} onClick={()=>act(row,true)}>삭제</button>
      </li>)}</ul>}
      {data&&!visible.length&&<p className="empty">열 수 있는 임시저장이 없습니다.</p>}
    </>}
  </details>
}
