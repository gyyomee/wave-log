import { useLayoutEffect, useRef } from 'react'

export function useJournalScroll(page,loading=false) {
  const position=useRef({top:0,id:null}),restore=useRef(false)
  useLayoutEffect(()=>{
    if(page==='detail')window.scrollTo({top:0,behavior:'instant'})
    if(page!=='journal' || loading || !restore.current)return
    restore.current=false
    const frame=requestAnimationFrame(()=>{
      document.getElementById('journal-entry-'+position.current.id)?.focus({preventScroll:true})
      window.scrollTo({top:position.current.top,behavior:'instant'})
    })
    return ()=>cancelAnimationFrame(frame)
  },[page,loading])
  return {
    remember:id=>{position.current={top:window.scrollY,id}},
    restore:()=>{restore.current=true},
  }
}
