import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import App from '../../src/App'
import {AuthProvider} from '../../src/auth/AuthContext'
import {supabase} from '../../src/lib/supabase'
import '../../src/styles.css'

const root=createRoot(document.getElementById('root'))
const local=location.hostname==='127.0.0.1' && location.port==='5192' &&
  import.meta.env.VITE_SUPABASE_URL==='http://127.0.0.1:5192/backend'
if(!local)root.render(<p>로컬 오프라인 검증 환경에서만 실행됩니다.</p>)
else {
  const actualOnline=Object.getOwnPropertyDescriptor(Navigator.prototype,'onLine').get.bind(navigator)
  Object.defineProperty(navigator,'onLine',{get:()=>actualOnline()&&localStorage.getItem('wave-log-qa-network')!=='offline'})
  function Controls(){
    const [mode,setMode]=useState(localStorage.getItem('wave-log-qa-network')||'online')
    const [message,setMessage]=useState('')
    async function network(event){
      const mode=event.target.value
      const result=await fetch('/__qa_network',{method:'POST',body:mode})
      if(!result.ok)return
      localStorage.setItem('wave-log-qa-network',mode);setMode(mode)
      window.dispatchEvent(new Event(mode==='offline'?'offline':'online'))
    }
    async function login(event){
      event.preventDefault()
      const values=new FormData(event.currentTarget)
      const credentials={email:String(values.get('email')),password:String(values.get('password'))}
      const result=event.nativeEvent.submitter.value==='signup'
        ?await supabase.auth.signUp(credentials):await supabase.auth.signInWithPassword(credentials)
      setMessage(result.error?'테스트 계정 인증 실패':'로컬 테스트 계정 인증 완료')
    }
    return <details><summary>로컬 검증 제어</summary>
      <label>테스트 연결<select value={mode} onChange={network}>
        <option value="online">정상</option><option value="slow">지연</option><option value="offline">차단</option><option value="lost">저장 응답 유실</option>
      </select></label>
      <form onSubmit={login}>
        <label>테스트 이메일<input type="email" name="email" required/></label>
        <label>테스트 비밀번호<input type="password" name="password" required minLength="8"/></label>
        <button value="signup">로컬 계정 만들기</button><button value="signin">로컬 계정 로그인</button>
      </form><p role="status">{message}</p>
    </details>
  }
  root.render(<><Controls/><AuthProvider><App/></AuthProvider></>)
}
