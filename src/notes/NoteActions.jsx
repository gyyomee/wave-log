import {useEffect,useRef,useState} from 'react'

export default function NoteActions({row,busy,editing,bindFocus,onEdit,onDelete}) {
  const [open,setOpen]=useState(false)
  const root=useRef(null),trigger=useRef(null),menu=useRef(null),last=useRef(false)
  const items=()=>[...(menu.current?.querySelectorAll('button:not(:disabled)')||[])]
  const close=(restore=false)=>{setOpen(false);if(restore)trigger.current?.focus()}
  useEffect(()=>{
    if(!open)return
    const buttons=items()
    ;(last.current?buttons.at(-1):buttons[0])?.focus()
    const outside=e=>{if(!root.current?.contains(e.target))setOpen(false)}
    document.addEventListener('pointerdown',outside)
    return()=>document.removeEventListener('pointerdown',outside)
  },[open])
  useEffect(()=>{if(busy)setOpen(false)},[busy])
  function navigate(e) {
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);return}
    const buttons=items(),index=buttons.indexOf(document.activeElement)
    let next
    if(e.key==='ArrowDown')next=(index+1)%buttons.length
    if(e.key==='ArrowUp')next=(index-1+buttons.length)%buttons.length
    if(e.key==='Home')next=0
    if(e.key==='End')next=buttons.length-1
    if(next!==undefined){e.preventDefault();buttons[next]?.focus()}
  }
  const date=new Intl.DateTimeFormat('ko-KR',{year:'numeric',month:'long',day:'numeric'}).format(new Date(row.created_at))
  // A pointer press can blur the focused menu item without moving focus to
  // the pressed button. Let its click (or the outside pointer handler) finish.
  return <div className="note-actions" ref={root} onBlur={e=>{if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
    <button className="note-menu-trigger" type="button" ref={node=>{trigger.current=node;bindFocus('button-'+row.id)(node)}} disabled={busy}
      aria-label="노트 더보기" title="수정 및 삭제" aria-describedby={'note-content-'+row.id} aria-haspopup="menu" aria-expanded={open} aria-controls={open?'note-menu-'+row.id:undefined}
      onClick={()=>{last.current=false;setOpen(value=>!value)}} onKeyDown={e=>{
        if(['ArrowDown','ArrowUp'].includes(e.key)){
          e.preventDefault();last.current=e.key==='ArrowUp'
          if(open){const buttons=items();(last.current?buttons.at(-1):buttons[0])?.focus()}
          else setOpen(true)
        }
        if(e.key==='Escape')close(true)
      }}><span aria-hidden="true">···</span></button>
    {open && <div className="note-menu-popup">
      <time dateTime={row.created_at}>{date}</time>
      <div id={'note-menu-'+row.id} ref={menu} role="menu" aria-label="노트 작업" onKeyDown={navigate}>
        <button role="menuitem" type="button" disabled={busy||editing} onClick={()=>{close(true);onEdit(row)}}>수정</button>
        <button role="menuitem" type="button" className="danger" disabled={busy} onClick={()=>{close(true);onDelete(row)}}>삭제</button>
      </div>
    </div>}
  </div>
}
