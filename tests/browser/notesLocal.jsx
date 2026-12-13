import React,{useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import SurfNotes from '../../src/notes/SurfNotes'
import Journal from '../../src/journal/Journal'
import {AuthContext} from '../../src/auth/AuthContext'
import '../../src/styles.css'
import '../../src/journal/journal.css'

const root=createRoot(document.getElementById('root'))
const url=import.meta.env.VITE_SUPABASE_URL
const journalMode=new URLSearchParams(location.search).has('journal')
if(!['localhost','127.0.0.1'].includes(location.hostname)||!/^http:\/\/(127\.0\.0\.1|localhost):54321\/?$/.test(url)){
  root.render(<p>로컬 Supabase 테스트 환경에서만 실행됩니다.</p>)
}else{
  const listeners=new Set(),log=[]
  // WebKit may blur a focused button without focusing the clicked button.
  document.addEventListener('mousedown',event=>{
    if(document.querySelector('#simulate-null-focus')?.checked&&event.target.closest('[role=menuitem]'))
      document.activeElement?.blur()
  },true)
  const original=globalThis.fetch
  globalThis.fetch=async (input,init)=>{
    const response=await original(input,init)
    const address=typeof input==='string'||input instanceof URL?String(input):input.url
    const method=init?.method??input?.method??'GET'
    const path=new URL(address,location.origin).pathname
    if(journalMode?path.startsWith('/rest/v1/') : path==='/rest/v1/surf_notes'){
      log.push(method+' '+response.status+(journalMode?' '+path.split('/').at(-1):''))
      for(const notify of listeners)notify(log.join(' · '))
    }
    return response
  }
  const {supabase}=await import('../../src/lib/supabase')
  function LocalNotes(){
    const [id,setId]=useState(''),[error,setError]=useState(''),[requests,setRequests]=useState('')
    const [starting,setStarting]=useState(false)
    useEffect(()=>{
      const {data}=supabase.auth.onAuthStateChange((_,session)=>setId(session?.user?.id??''))
      listeners.add(setRequests)
      return()=>{listeners.delete(setRequests);data.subscription.unsubscribe()}
    },[])
    async function setup(event){
      event?.preventDefault()
      setStarting(true)
      setError('')
      const values=journalMode?new FormData(event.currentTarget):null
      const credentials=values?{email:String(values.get('email')),password:String(values.get('password'))}:{
        email:'wave-log-notes-qa-'+crypto.randomUUID()+'@example.test',
        password:crypto.randomUUID(),
      }
      const {error}=event?.nativeEvent.submitter?.value==='signin'
        ?await supabase.auth.signInWithPassword(credentials)
        :await supabase.auth.signUp(credentials)
      if(error)setError(error.message)
      setStarting(false)
    }
    return <div className="journal-shell"><h1>로컬 Supabase {journalMode?'저널':'노트'} 검증</h1>
      {!journalMode&&<label><input id="simulate-null-focus" type="checkbox"/>포커스 해제 순서 재현</label>}
      <output aria-label="HTTP 요청">{requests}</output>
      {journalMode&&id&&<button onClick={()=>supabase.auth.signOut({scope:'local'})}>로컬 테스트 계정 로그아웃</button>}
      {error&&<p role="alert">{error}</p>}
      {journalMode?(id?<AuthContext.Provider value={{user:{id}}}><Journal/></AuthContext.Provider>:
        <form onSubmit={setup}>
          <p>실제 계정 정보가 아닌 로컬 검증용 정보만 사용하세요.</p>
          <label>테스트 이메일<input name="email" type="email" required/></label>
          <label>테스트 비밀번호<input name="password" type="password" minLength="8" required/></label>
          <button disabled={starting} value="signup">로컬 계정 만들기</button>
          <button disabled={starting} value="signin">로컬 계정 로그인</button>
        </form>):
        <main className="journal-content">{id?<SurfNotes userId={id}/>:<button onClick={()=>setup()} disabled={starting}>격리된 테스트 계정 만들기</button>}</main>}
    </div>
  }
  root.render(<LocalNotes/>)
}
