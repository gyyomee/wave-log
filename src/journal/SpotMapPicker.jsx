import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import markerUrl from 'leaflet/dist/images/marker-icon.png'
import markerRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png'
import shadowUrl from 'leaflet/dist/images/marker-shadow.png'
import { resolvePin } from '../services/locationTimezone.js'
import { mapPoint } from './mapPoint.js'
const icon=L.icon({iconUrl:markerUrl,iconRetinaUrl:markerRetinaUrl,shadowUrl,iconSize:[25,41],iconAnchor:[12,41],shadowSize:[41,41]})
export default function SpotMapPicker({anchor,name,onSelect,onClose,resolveLocation=resolvePin}) {
  const element=useRef(null),mapRef=useRef(null),[pin,setPin]=useState(null),[customName,setCustomName]=useState(name || ''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[tileError,setTileError]=useState(false)
  useEffect(()=>{
    const initial=mapPoint(anchor)
    const map=L.map(element.current,{worldCopyJump:true}).setView(initial?[initial.latitude,initial.longitude]:[20,0],initial?13:2)
    mapRef.current=map
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,updateWhenIdle:true,keepBuffer:1,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).on('tileerror',()=>setTileError(true)).addTo(map)
    let marker
    const choose=latlng=>{
      const wrapped=map.wrapLatLng(latlng),p=mapPoint({latitude:wrapped.lat,longitude:wrapped.lng})
      if(!p)return
      setPin(p);setError('')
      if(!marker){marker=L.marker([p.latitude,p.longitude],{icon,draggable:true,keyboard:true,alt:'선택한 서핑 위치'}).addTo(map);marker.on('dragend',()=>choose(marker.getLatLng()))}
      else marker.setLatLng([p.latitude,p.longitude])
    }
    map.on('click',e=>choose(e.latlng))
    mapRef.current.chooseCenter=()=>choose(map.getCenter())
    const observer=new ResizeObserver(()=>map.invalidateSize());observer.observe(element.current)
    return()=>{observer.disconnect();map.remove();mapRef.current=null}
  },[])
  async function confirm() {
    if(!pin || !customName.trim())return
    setBusy(true);setError('')
    try {await onSelect(await resolveLocation(pin,customName.trim()));onClose()}catch(e){setError(e.message)}finally{setBusy(false)}
  }
  return <section className="spot-map-picker" aria-label="지도에서 서핑 위치 선택">
    <label>스팟 이름<input maxLength={200} value={customName} onChange={e=>setCustomName(e.target.value)}/></label>
    <div className="spot-map" ref={element} role="region" aria-label="서핑 위치 지도"/>
    <p>직접 지정한 위치이며 확인된 서핑 포인트가 아닙니다.</p>
    {tileError && <p role="alert">지도를 불러오지 못했습니다. 연결 상태를 확인해 주세요.</p>}
    {pin && <p role="status">핀 위치 선택됨</p>}
    {error && <p role="alert">{error}</p>}
    <div className="map-actions"><button type="button" disabled={busy} onClick={()=>mapRef.current?.chooseCenter()}>지도 중심 선택</button><button type="button" disabled={busy} onClick={onClose}>닫기</button><button type="button" disabled={busy || !pin || !customName.trim()} onClick={confirm}>{busy?'위치 확인 중...':'이 위치 사용'}</button></div>
  </section>
}
