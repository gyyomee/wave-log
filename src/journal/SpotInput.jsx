import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { matchSpots } from './suggestions'
import { searchPlaces } from '../services/placeSearch'
const SpotMapPicker=lazy(()=>import('./SpotMapPicker'))
export default function SpotInput({spots,value,onChange,onSelect,locationValid=false,selectedSpot=null,onModeChange=()=>{},search=searchPlaces,resolveMapLocation,offline=false,initialProvider='kakao'}) {
  const id=useId(),touching=useRef(false),[open,setOpen]=useState(false),[active,setActive]=useState(-1),[external,setExternal]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState(''),[provider,setProvider]=useState(initialProvider),[mapOpen,setMapOpen]=useState(false),[anchor,setAnchor]=useState(null)
  useEffect(()=>{
    let current=true
    const controller=new AbortController()
    setExternal([]);setError('');setActive(-1)
    if(offline || !open || value.trim().length<2){setLoading(false);return}
    setLoading(true)
    const timer=setTimeout(async()=>{
      try{const rows=await search(value,provider,null,{signal:controller.signal});if(current)setExternal(rows)}
      catch(e){if(current)setError(e.message)}finally{if(current)setLoading(false)}
    },500)
    return()=>{current=false;controller.abort();clearTimeout(timer)}
  },[value,open,provider,search,offline])
  useEffect(()=>{if(open && active>=0) document.getElementById(id+'-'+active)?.scrollIntoView({block:'nearest'})},[open,active,id])
  const matches=[...matchSpots(spots,value),...external]
  async function choose(spot){setAnchor(spot);setOpen(false);setActive(-1);await onSelect(spot)}
  return <div className="spot-autocomplete" onBlur={e=>{if(!touching.current && !e.currentTarget.contains(e.relatedTarget))setOpen(false)}}>
    <div className="spot-search-mode"><label htmlFor={id}>서핑 스팟</label><select aria-label="스팟 검색 지역" value={provider} onChange={e=>{setProvider(e.target.value);onModeChange(e.target.value);setOpen(true)}}><option value="kakao">국내</option><option value="geoapify">해외</option></select></div>
    <input id={id} required maxLength={200} role="combobox" autoComplete="off" aria-autocomplete="list" aria-expanded={open} aria-controls={id+'-options'} aria-activedescendant={open && active>=0?id+'-'+active:undefined}
      value={value} onFocus={()=>setOpen(true)} onChange={e=>{onChange(e.target.value);setOpen(true);setActive(-1)}}
      onKeyDown={e=>{
        if(e.key==='Escape' || e.key==='Tab')setOpen(false)
        if(e.key==='ArrowDown' || e.key==='ArrowUp'){e.preventDefault();setOpen(true);setActive(a=>Math.max(0,Math.min(matches.length-1,a+(e.key==='ArrowDown'?1:-1))))}
        if(e.key==='Enter' && open && active>=0 && matches[active]){e.preventDefault();choose(matches[active]).catch(e=>setError(e.message))}
      }}/>
    {open && <ul id={id+'-options'} role="listbox" aria-label="서핑 스팟 검색 결과" className="spot-options" onPointerDown={()=>{touching.current=true}} onPointerUp={()=>{touching.current=false}} onPointerCancel={()=>{touching.current=false}}>{matches.map((s,i)=><li key={s.id} id={id+'-'+i} role="option" aria-selected={active===i} onMouseDown={e=>e.preventDefault()} onClick={()=>choose(s).catch(e=>setError(e.message))}>{s.name}<small>{s.external?'검색 장소 · ':'내 스팟 · '}{s.region || '지역 미등록'} · {s.country_name || s.country_code || s.country || '국가 미등록'}</small></li>)}</ul>}
    {loading && <small role="status">장소 검색 중...</small>}
    {error && <small role="alert">{error}</small>}
    {open && !locationValid && value.trim() && !loading && !matches.length && <small role="status">{offline?'오프라인입니다. 스팟 이름을 임시저장하고 연결 후 위치를 확인할 수 있어요.':'검색 결과 없음. 가까운 지역을 검색하거나 지도에서 위치를 지정할 수 있습니다.'}</small>}
    {provider==='geoapify' && <small>검색: <a href="https://www.geoapify.com/" target="_blank" rel="noreferrer">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a></small>}
    <button type="button" disabled={offline} onClick={()=>{setMapOpen(v=>!v);setOpen(false)}}>지도에서 위치 지정</button>
    {mapOpen && <Suspense fallback={<p role="status">지도 불러오는 중...</p>}><SpotMapPicker resolveLocation={resolveMapLocation} anchor={selectedSpot || anchor} name={value} onSelect={choose} onClose={()=>setMapOpen(false)}/></Suspense>}
  </div>
}
