import {useEffect,useState} from 'react'
import {listLocal,removeDraft} from './store'
import {cloudDraftError} from '../services/cloudJournalDrafts'

export function JournalDeviceStatus({queue,offlineIdentity,ready,onReview}) {
  const {rows,running,error,message,offline,retry}=queue
  if (!rows.length && !running && !error && !message && !offline && !offlineIdentity && !ready) return null
  return <div className="journal-device" aria-label="기기 저장과 동기화">
    <p role="status">{[
      offline?'오프라인':offlineIdentity?'기기에 저장된 계정':ready?'오프라인 사용 준비 완료':'',
      running?'동기화 중':rows.length?'동기화 대기 · '+rows.length+'건':'',
      rows.length && message==='저장 완료' ? '' : message,
    ].filter(Boolean).join(' · ')}</p>
    {error&&<p role="alert">{error}</p>}
    {rows.some(row=>row.code==='PWL06')&&<p role="alert">다른 기기나 탭에서 수정한 기록이 있습니다. 동기화 내역에서 최신 기록을 확인해 주세요.</p>}
    {!!rows.length&&<details>
      <summary>동기화 내역 · {rows.length}건</summary>
      <button type="button" onClick={retry} disabled={running||offline}>다시 동기화</button>
      <ul>{rows.map(row=><li key={row.id}>
        <strong>{row.request.draft?.name||'서핑 기록'} · {row.request.draft?.form?.date||''}{row.request.type==='cloud-create'?' · 클라우드 임시저장':''}</strong>
        <small> {row.state==='action'?'확인 필요':row.state==='auth'?'로그인 확인 필요':row.state==='paused'?'동기화 실패 · 수동 확인 필요':row.state==='retry'?'동기화 실패 · 다시 시도 예정':'동기화 대기'}</small>
        {['PWL04','PWL05'].includes(row.code)&&<p>{cloudDraftError({code:row.code})} 이 요청은 자동으로 새 기록으로 변경되지 않습니다.</p>}
        {row.code==='PWL06'&&<p>다른 기기나 탭에서 수정한 기록입니다. 내 입력은 이 기기에 보관되어 있습니다.</p>}
        {row.code==='PWL07'&&<p>이전 버전의 수정 요청입니다. 최신 기록을 확인한 뒤 반영할 내용을 선택해 주세요.</p>}
        {row.request.args.p_create===false&&['PWL06','PWL07'].includes(row.code)&&
          <button type="button" disabled={offline} onClick={()=>onReview(row)}>최신 기록 확인</button>}
        <details><summary>제출한 내용 보기</summary>
          <p>{row.request.draft?.form?.start||''}–{row.request.draft?.form?.end||''} {row.request.args.p_session?.session_timezone}</p>
          <p>{row.request.draft?.form?.notes||''}</p>
        </details>
      </li>)}</ul>
      <button type="button" onClick={()=>{
        const url=URL.createObjectURL(new Blob([JSON.stringify(rows.map(row=>row.request),null,2)],{type:'application/json'}))
        const link=document.createElement('a');link.href=url;link.download='wave-log-pending-recovery.json';link.click()
        setTimeout(()=>URL.revokeObjectURL(url),1000)
      }}>동기화 대기 기록 내보내기</button>
    </details>}
  </div>
}

export function LocalDraftList({owner,revision,onOpen}) {
  const [open,setOpen]=useState(false),[rows,setRows]=useState([]),[error,setError]=useState('')
  useEffect(()=>{
    if(!open)return
    let live=true
    listLocal(owner,'draft').then(rows=>{if(live)setRows(rows.sort((a,b)=>b.updated-a.updated))})
      .catch(()=>{if(live)setError('기기의 임시저장을 불러오지 못했습니다.')})
    return()=>{live=false}
  },[open,owner,revision])
  return <details className="journal-drafts" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>이 기기의 임시저장</summary>
    <p>이 기기의 임시저장은 마지막 저장 후 7일간 보관됩니다.</p>
    {error&&<p role="alert">{error}</p>}
    {!rows.length?<p className="empty">열 수 있는 기기 임시저장이 없습니다.</p>:<ul>{rows.map(row=><li key={row.id}>
      <button type="button" onClick={async()=>{
        try {
          const latest=(await listLocal(owner,'draft')).find(item=>item.id===row.id)
          if(!latest){setRows(old=>old.filter(item=>item.id!==row.id));return setError('더 이상 열 수 없는 임시저장입니다.')}
          onOpen(latest)
        } catch {setError('이 임시저장을 열지 못했습니다.')}
      }}>{row.value.name||'이름 없는 서핑 기록'} · {row.value.form.date}</button>
      <button type="button" onClick={async()=>{
        if(!window.confirm('이 기기의 임시저장을 삭제할까요? 클라우드 임시저장은 지우지 않습니다.'))return
        try {await removeDraft(owner,row.id,row.revision);setRows(old=>old.filter(item=>item.id!==row.id))}
        catch {setError('임시저장을 삭제하지 못했습니다. 목록을 다시 열어 주세요.')}
      }}>기기 초안 삭제</button>
    </li>)}</ul>}
  </details>
}
