import {authenticatedClient,execute} from './dataAccess.js'
const cache=new Map()
export function searchPlaces(query,provider='kakao',point=null,{signal}={}) {
  return execute(async()=>{
    signal?.throwIfAborted()
    if(!point && query.trim().length<2)return []
    if(!['kakao','geoapify'].includes(provider))throw new Error('검색 방식을 확인해 주세요.')
    const {client,userId}=await authenticatedClient()
    signal?.throwIfAborted()
    const body=point?{provider,action:'reverse',latitude:point.latitude,longitude:point.longitude}:{provider,query:query.trim().slice(0,80)}
    const key=JSON.stringify([userId,body]),hit=cache.get(key)
    if(hit && hit.expires>Date.now() && !hit.signal?.aborted && (hit.done || hit.signal===signal))return hit.promise
    const entry={signal,done:false,expires:Date.now()+300000}
    entry.promise=(async()=>{
      const {data,error}=await client.functions.invoke('search-places',{body,signal})
      signal?.throwIfAborted()
      if(error || !Array.isArray(data?.places)){
        let details=data
        try{if(error?.context?.json)details=await error.context.json()}catch{/* Never expose provider internals. */}
        const messages={GEOAPIFY_NOT_CONFIGURED:'해외 장소 검색을 준비 중입니다. 국내 검색은 사용할 수 있습니다.',KAKAO_NOT_CONFIGURED:'국내 장소 검색을 준비 중입니다.',RATE_LIMITED:'검색 요청이 많습니다. 잠시 후 다시 시도해 주세요.',UNAUTHENTICATED:'로그인 상태를 확인한 뒤 다시 검색해 주세요.'}
        throw new Error(messages[details?.code] || '장소 검색을 사용할 수 없습니다. 잠시 후 다시 시도해 주세요.')
      }
      entry.done=true
      return data.places
    })().catch(error=>{if(cache.get(key)===entry)cache.delete(key);throw error})
    cache.set(key,entry);if(cache.size>100)cache.delete(cache.keys().next().value)
    return entry.promise
  })
}
