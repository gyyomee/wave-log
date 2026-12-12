import {useEffect,useMemo,useState,useSyncExternalStore} from 'react'
import {getWaveRange,saveWaveRange} from '../services/userPreferences.js'
import {createWaveRangeStore} from './waveRange.js'
import './waveRange.css'

const rangeApi={load:getWaveRange,save:saveWaveRange}
export function useWaveRange(userId,api=rangeApi) {
  const store=useMemo(()=>createWaveRangeStore({load:()=>api.load(userId),save:range=>api.save(userId,range)}),[userId,api])
  const state=useSyncExternalStore(store.subscribe,store.snapshot,store.snapshot)
  useEffect(()=>{if(userId)store.load();return store.cancel},[store,userId])
  return {...state,save:store.save,retry:store.load}
}
export default function WaveRangeControl({userId,api}) {
  const state=useWaveRange(userId,api)
  const [draft,setDraft]=useState({}),[saved,setSaved]=useState(false)
  const min=draft.min??state.range?.min??'',max=draft.max??state.range?.max??''
  function edit(key,value){setSaved(false);setDraft(old=>({...old,[key]:value}))}
  async function write(low,high) {
    setSaved(false)
    if(await state.save(low,high)){setDraft({});setSaved(true)}
  }
  const disabled=!state.ready || state.loading || state.saving
  return <section className="wind-unit-control wave-range-control" aria-label="선호 파도">
    <h3>선호 파도</h3>
    <p>선호하는 파도 높이를 설정하면 개인 맞춤 예보에 반영합니다.</p>
    <p className="condition-note">해상 모델의 유의파고는 해변에서 실제로 부서지는 파도의 높이와 다를 수 있습니다. 최소 또는 최대만 설정할 수도 있습니다.</p>
    <form className="journal-form" onSubmit={e=>{e.preventDefault();write(min,max)}}>
      <fieldset disabled={state.saving}><div className="form-grid">
        <label>최소 파고 (m)<input type="number" inputMode="decimal" step="any" min="0" value={min} onChange={e=>edit('min',e.target.value)}/></label>
        <label>최대 파고 (m)<input type="number" inputMode="decimal" step="any" min="0" value={max} onChange={e=>edit('max',e.target.value)}/></label>
      </div></fieldset>
      <div className="actions"><button type="submit" disabled={disabled}>{state.saving?'저장 중...':'범위 저장'}</button><button type="button" disabled={disabled} onClick={()=>write(null,null)}>설정 안 함</button></div>
    </form>
    {state.loading && userId && <p role="status">저장된 선호 파도를 불러오는 중입니다.</p>}
    {state.error && <div role="alert"><p>{state.error}</p>{!state.ready && <><p>입력은 할 수 있지만 설정을 확인하기 전에는 저장할 수 없습니다.</p><button type="button" onClick={state.retry}>다시 불러오기</button></>}</div>}
    {saved && <p role="status">선호 파도를 저장했습니다.</p>}
  </section>
}
