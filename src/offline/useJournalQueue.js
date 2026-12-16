import {useEffect,useRef,useState} from 'react'
import {saveAtomicJournal} from '../services/atomicJournal'
import {createCloudDraft} from '../services/cloudJournalDrafts'
import {clearJournalDraft,listLegacyJournalDrafts} from '../journal/journalDraft'
import {enqueue,listLocal,storageMayBeCleared,updateQueue} from './store'
import {retryMetadata} from './retry'

export function useJournalQueue(owner, enabled, onSaved, managed=true) {
  const [rows,setRows]=useState([]),[running,setRunning]=useState(false)
  const [error,setError]=useState(''),[message,setMessage]=useState('')
  const [offline,setOffline]=useState(()=>navigator.onLine===false)
  const active=useRef(false),working=useRef(false),current=useRef({enabled,onSaved})
  current.current={enabled,onSaved}

  async function sync(manual=false) {
    if (working.current || !active.current) return
    working.current=true
    try {
      setError('')
      const pending=await listLocal(owner,'queue')
      if (!active.current) return
      setRows(pending)
      if(await storageMayBeCleared(owner) && active.current)
        setError('브라우저가 기기 저장소를 지웠을 수 있습니다. 서버의 기록과 내보낸 백업을 확인해 주세요.')
      if (!pending.length) {
        setMessage(previous=>previous==='저장 완료'?previous:'')
        return
      }
      if (!current.current.enabled || navigator.onLine===false) return
      let confirmed=false
      const work=async()=>{
        const latest=(await listLocal(owner,'queue')).sort((a,b)=>a.updated-b.updated)
        for (const row of latest) {
          if (!active.current || !current.current.enabled || navigator.onLine===false) break
          if (['action','paused'].includes(row.state) && !manual) continue
          if (!manual && row.next>Date.now()) break
          setRunning(true)
          let result
          try {
            result=row.request.type==='cloud-create'
              ?{cloud:await createCloudDraft(owner,row.request.args)}
              :await saveAtomicJournal(owner,row.request.args)
          }
          catch (failure) {
            const metadata=retryMetadata(row,failure)
            await updateQueue(owner,row.id,metadata)
            if (metadata.state!=='action') break
            continue
          }
          await updateQueue(owner,row.id,null)
          if (!active.current) break
          current.current.onSaved(result.session,{navigate:false,equipment:result.equipment,replayed:result.replayed,
            deleted:result.deleted,cloud:result.cloud})
          if(result.cloud?.closed)setError('클라우드 임시저장은 이미 삭제·만료되었거나 확정되었습니다. 다시 만들지 않았습니다.')
          confirmed=true
        }
      }
      if (navigator.locks)
        await navigator.locks.request('wave-log-sync:'+owner,{ifAvailable:true},lock=>lock?work():undefined)
      else await work()
      const latest=await listLocal(owner,'queue')
      if (active.current) {
        setRows(latest)
        if(confirmed)setMessage(latest.length?'일부 기록만 저장되었습니다.':'저장 완료')
      }
    } catch {
      if (active.current) setError('기기 저장소를 확인하지 못했습니다. 저장 공간과 브라우저 설정을 확인해 주세요.')
    } finally {
      working.current=false
      if (active.current) setRunning(false)
    }
  }

  useEffect(()=>{
    if(!managed)return
    active.current=true
    function trigger() {
      setOffline(navigator.onLine===false)
      if (document.visibilityState!=='hidden') sync()
    }
    async function start() {
      void listLocal(owner,'draft').catch(()=>{}) // Expire ordinary drafts even if the list stays closed.
      // Migrate recovery requests that remain in a pre-upgrade tab.
      try {
        for(const {request,sessionId} of listLegacyJournalDrafts(owner)) {
          await enqueue(owner,request)
          clearJournalDraft(owner,sessionId,request.args.p_request_id)
        }
      } catch {
        if (active.current) setError('이전 저장 요청을 옮기지 못했습니다. 기존 탭을 닫지 말고 저장소 설정을 확인해 주세요.')
        return
      }
      if (active.current) trigger()
    }
    start()
    for (const event of ['online','offline','focus']) window.addEventListener(event,trigger)
    document.addEventListener('visibilitychange',trigger)
    const timer=setInterval(trigger,15000)
    return ()=>{
      active.current=false
      for (const event of ['online','offline','focus']) window.removeEventListener(event,trigger)
      document.removeEventListener('visibilitychange',trigger)
      clearInterval(timer)
    }
  },[owner,managed])
  useEffect(()=>{if(enabled)sync()},[enabled])

  async function submit(request,id,revision) {
    await enqueue(owner,request,id,revision)
    if (!active.current) return
    setMessage('기기에 저장되었습니다. 인터넷 연결이 복구되면 동기화합니다.')
    try {setRows(await listLocal(owner,'queue'))} catch { /* The enqueue transaction already committed. */ }
    void sync()
  }
  return {rows,running,error,message,offline,submit,retry:()=>sync(true)}
}
