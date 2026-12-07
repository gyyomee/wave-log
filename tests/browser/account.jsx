// Dev-only synthetic fixture. Every sensitive operation is injected and never touches Supabase.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import AccountDataManagement from '../../src/preferences/AccountDataManagement'
import MyPage from '../../src/preferences/MyPage'
import '../../src/styles.css'
import '../../src/journal/journal.css'
function Fixture(){
  const [page,setPage]=useState('account'),[status,setStatus]=useState(''),[mode,setMode]=useState('success')
  return <main className="journal-shell"><h1>Wave Log</h1><p>저장되지 않는 계정 관리 테스트</p><nav><button onClick={()=>setPage('account')}>마이페이지</button><select aria-label="가상 처리 결과" value={mode} onChange={e=>setMode(e.target.value)}><option value="success">성공</option><option value="failure">실패</option></select></nav>
    <section className="journal-content">{page==='account'?<MyPage nickname="테스트 서퍼" onStatistics={()=>setStatus('통계')} onEquipment={()=>setStatus('장비')} onSettings={()=>setPage('settings')} onLogout={()=>setStatus('로그아웃')}/>:
    <AccountDataManagement userId="fixture" exportData={async()=>({format:'synthetic',journal_summary:[]})} download={(_,format)=>setStatus(format+' 준비됨')} deleteAccount={async()=>{if(mode==='failure')throw Error('카카오 연결 해제 실패 · 가상 계정은 보존됨');setStatus('가상 계정 삭제 완료')}} onDeleted={async()=>setPage('account')}/>}
    <output aria-label="가상 처리 결과 표시">{status}</output></section></main>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
