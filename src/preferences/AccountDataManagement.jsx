import {useEffect,useRef,useState} from 'react'
import {exportMyData,downloadExport} from '../services/dataExport'
import {requestAccountDeletion} from '../services/accountDeletion'

export default function AccountDataManagement({userId,onDeleted,exportData=exportMyData,download=downloadExport,deleteAccount=requestAccountDeletion}) {
  const [busy,setBusy]=useState(''),[message,setMessage]=useState(''),[error,setError]=useState('')
  const [confirmed,setConfirmed]=useState(false),[phrase,setPhrase]=useState(''),[deleted,setDeleted]=useState(false)
  const pending=useRef(false),active=useRef(true)
  useEffect(()=>{active.current=true;return()=>{active.current=false}},[])
  async function run(action,work) {
    if(pending.current)return
    pending.current=true;setBusy(action);setError('');setMessage('')
    try{await work()}catch(e){if(active.current)setError(e.message || '처리 결과를 확인하지 못했습니다. 다시 확인해 주세요.')}
    finally{pending.current=false;if(active.current)setBusy('')}
  }
  function exportFile(format) {
    return run(format,async()=>{
      const document=await exportData(userId)
      if(active.current){download(document,format);setMessage('데이터 파일을 준비했습니다. 다운로드를 확인해 주세요.')}
    })
  }
  async function cleanup() {
    if(!onDeleted)throw new Error('계정은 삭제되었지만 로그아웃을 완료하지 못했습니다. 페이지를 새로고침해 주세요.')
    try{await onDeleted()}catch{throw new Error('계정은 삭제되었습니다. 기기에서 로그아웃을 마치려면 아래 버튼을 다시 눌러 주세요.')}
  }
  function remove(event) {
    event.preventDefault()
    if(!confirmed || phrase!=='회원 탈퇴' || deleted)return
    return run('delete',async()=>{
      await deleteAccount(userId,phrase)
      if(active.current)setDeleted(true)
      await cleanup()
    })
  }
  return <div className="account-data">
    <section aria-labelledby="export-heading">
      <h3 id="export-heading">내 데이터 내보내기</h3>
      <p>JSON에는 일지와 환경·조석 정보, 스팟, 장비, 서핑 노트, 환경설정이 포함됩니다. CSV는 일지 요약입니다.</p>
      <p>내보내는 동안 다른 창에서 기록을 수정하지 마세요. 다운로드 파일은 안전하게 보관해 주세요.</p>
      <div className="actions">
        <button type="button" disabled={!!busy || !userId || deleted} onClick={()=>exportFile('json')}>JSON 내보내기</button>
        <button type="button" disabled={!!busy || !userId || deleted} onClick={()=>exportFile('csv')}>CSV 내보내기</button>
      </div>
    </section>
    <section className="account-danger" aria-labelledby="delete-heading">
      <h3 id="delete-heading">회원 탈퇴</h3>
      <p>탈퇴하면 Wave Log 계정과 모든 일지, 환경·조석 기록, 스팟, 장비, 서핑 노트, 환경설정이 영구 삭제되어 복구할 수 없습니다. 먼저 데이터를 내보내 주세요.</p>
      <p>Wave Log의 카카오 연결도 해제됩니다. 카카오 계정 자체나 다른 서비스는 삭제되지 않습니다.</p>
      <p>최근 30분 안에 로그인한 계정만 탈퇴할 수 있습니다.</p>
      {deleted ? <button type="button" disabled={!!busy} onClick={()=>run('cleanup',cleanup)}>로그아웃 마치기</button> :
        <details><summary>탈퇴 확인</summary>
          <form onSubmit={remove}>
            <label className="delete-consent"><input type="checkbox" checked={confirmed} disabled={!!busy} onChange={e=>setConfirmed(e.target.checked)}/>삭제 범위를 확인했으며, 복구할 수 없음에 동의합니다.</label>
            <label htmlFor="delete-confirmation">확인을 위해 ‘회원 탈퇴’를 입력해 주세요.</label>
            <input id="delete-confirmation" autoComplete="off" value={phrase} maxLength={20} disabled={!!busy} onChange={e=>setPhrase(e.target.value)}/>
            <button className="danger" disabled={!!busy || !userId || !confirmed || phrase!=='회원 탈퇴'}>회원 탈퇴</button>
          </form>
        </details>}
    </section>
    {busy && <p role="status">{busy==='json'||busy==='csv'?'데이터 준비 중...':'회원 탈퇴 처리 중...'}</p>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="form-message error">{error}</p>}
  </div>
}
