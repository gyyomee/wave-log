import {useEffect,useRef} from 'react'
import {putDraft,requestDurability} from './store'

export function useLocalDraft({owner,existing,ready,value,onError}) {
  const id=useRef(existing?.id)
  const revision=useRef(existing?.revision)
  const baseline=useRef(null),latest=useRef(null),closed=useRef(false),serial=useRef(Promise.resolve())
  const encoded=JSON.stringify(value)
  if (ready && baseline.current===null) baseline.current=encoded
  if (ready) latest.current={value,encoded}
  function flush(force=false) {
    const snapshot=latest.current
    if (!ready || !snapshot || closed.current) return Promise.resolve(false)
    const result=serial.current.catch(()=>{}).then(async()=>{
      // Compare after preceding writes: a user may revert while a write is pending.
      if (baseline.current===snapshot.encoded && (!force || revision.current==null)) return revision.current!=null
      id.current??=crypto.randomUUID()
      const row=await putDraft(owner,id.current,snapshot.value,revision.current)
      revision.current=row.revision
      baseline.current=snapshot.encoded
      return true
    })
    serial.current=result
    return result
  }
  useEffect(()=>{
    if(!ready)return
    const timer=setTimeout(()=>flush().catch(onError),650)
    return()=>clearTimeout(timer)
  },[encoded,ready])
  useEffect(()=>{
    if(!ready)return
    const hidden=()=>{if(document.visibilityState==='hidden')flush().catch(onError)}
    document.addEventListener('visibilitychange',hidden)
    return()=>{document.removeEventListener('visibilitychange',hidden);void flush().catch(()=>{})}
  },[ready])
  async function submit(write) {
    if (closed.current) throw new Error('DRAFT_CHANGED')
    closed.current=true
    await serial.current.catch(()=>{})
    try { await write(id.current,revision.current);void requestDurability() }
    catch(error){closed.current=false;throw error}
  }
  return {flush,submit}
}
