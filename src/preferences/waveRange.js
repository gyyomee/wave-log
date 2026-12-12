function bound(input) {
  if(input==null || typeof input==='string' && !input.trim())return null
  if(!['number','string'].includes(typeof input))throw new Error('0 이상의 유한한 파고를 입력해 주세요.')
  const n=Number(input)
  if(!Number.isFinite(n) || n<0)throw new Error('0 이상의 유한한 파고를 입력해 주세요.')
  return n
}
export function waveRange(min,max) {
  const range={min:bound(min),max:bound(max)}
  if(range.min!=null && range.max!=null && range.min>range.max)throw new Error('최소 파고는 최대 파고보다 클 수 없습니다.')
  return range
}
export const rangeFromRow=row=>waveRange(row?.preferred_wave_min_m,row?.preferred_wave_max_m)
export function waveRangeError(error,operation) {
  if(['42703','PGRST204'].includes(error?.code))return '선호 파도 저장에 필요한 DB 업데이트가 적용되지 않았거나 스키마를 읽을 수 없습니다. 관리자에게 설정을 확인해 주세요.'
  if(['UNAUTHENTICATED','AUTH_CHANGED'].includes(error?.code))return '로그인 상태를 확인한 뒤 다시 시도해 주세요.'
  return operation==='load'?'선호 파도를 불러오지 못했습니다. 저장된 설정은 변경하지 않았습니다.':'선호 파도를 저장하지 못했습니다. 입력한 값은 유지됩니다.'
}
export function compareWaveRange(height,range) {
  if(!range || range.min==null && range.max==null)return 'unset'
  if(!Number.isFinite(height) || height<0)return 'unknown'
  return (range.min==null || height>=range.min) && (range.max==null || height<=range.max)?'inside':'outside'
}
export function createWaveRangeStore({load,save}) {
  let state={range:null,ready:false,loading:true,saving:false,error:''},version=0
  const listeners=new Set()
  function update(patch){state={...state,...patch};for(const fn of listeners)fn()}
  return {
    snapshot:()=>state,
    subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn)},
    cancel:()=>{version++},
    async load(){
      if(state.saving)return
      const ticket=++version
      update({ready:false,loading:true,error:''})
      try {const range=rangeFromRow(await load());if(ticket===version)update({range,ready:true,loading:false})}
      catch(e){if(ticket===version)update({loading:false,error:waveRangeError(e,'load')})}
    },
    async save(min,max){
      if(!state.ready || state.loading || state.saving)return false
      let range
      try {range=waveRange(min,max)}catch(e){update({error:e.message});return false}
      const ticket=++version
      update({saving:true,error:''})
      try {
        const row=await save(range)
        if(!row)throw new Error('Range was not saved')
        const saved=rangeFromRow(row)
        if(saved.min!==range.min || saved.max!==range.max)throw new Error('Range was not saved')
        if(ticket!==version)return false
        update({range:saved,saving:false})
        return true
      } catch(e){
        if(ticket===version)update({saving:false,ready:!['42703','PGRST204','UNAUTHENTICATED','AUTH_CHANGED'].includes(e?.code),error:waveRangeError(e,'save')})
        return false
      }
    },
  }
}
