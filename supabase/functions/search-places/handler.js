const validZone=value=>{try{return typeof value==='string' && value.includes('/') && !!new Intl.DateTimeFormat('en',{timeZone:value})}catch{return false}}
const point=(lat,lon)=>typeof lat==='number' && typeof lon==='number' && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat)<=90 && Math.abs(lon)<=180
export function geoPlaces(data) {
  return (Array.isArray(data.results)?data.results:[]).filter(p=>point(p.lat,p.lon)).slice(0,8).map(p=>({
    id:'geoapify:'+(p.place_id || [p.lat,p.lon,p.formatted].join(':')),external:true,name:p.name || p.address_line1 || p.formatted,
    region:p.address_line2 || [p.city,p.state].filter(Boolean).join(', '),
    country:(p.country_code || '').toUpperCase() || null,country_code:(p.country_code || '').toUpperCase() || null,country_name:p.country || null,
    latitude:p.lat,longitude:p.lon,timezone:validZone(p.timezone?.name)?p.timezone.name:null,
    search_provider:'geoapify',external_place_id:p.place_id || null,
  })).filter(p=>typeof p.name==='string' && p.name.trim())
}
export function createSearchHandler({env,fetcher=fetch,clock=Date.now}) {
  const buckets=new Map(),cache=new Map()
  return async req=>{
    const origin=req.headers.get('origin') || '',allowed=(env('PLACE_SEARCH_ALLOWED_ORIGINS') || '').split(',').map(s=>s.trim()).filter(Boolean)
    const headers={'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info','Access-Control-Allow-Methods':'POST, OPTIONS','Vary':'Origin','Content-Type':'application/json','Cache-Control':'no-store',...(allowed.includes(origin)?{'Access-Control-Allow-Origin':origin}:{})}
    const reply=(status,error,code)=>new Response(JSON.stringify({error,code}),{status,headers})
    if(!origin || !allowed.includes(origin)) return reply(403,'Origin not allowed','ORIGIN_DENIED')
    if(req.method==='OPTIONS') return new Response(null,{status:204,headers})
    if(req.method!=='POST') return reply(405,'POST required','METHOD_NOT_ALLOWED')
    const authorization=req.headers.get('authorization') || ''
    if(!authorization.startsWith('Bearer ')) return reply(401,'Sign in required','UNAUTHENTICATED')
    try {
      const auth=await fetcher(env('SUPABASE_URL')+'/auth/v1/user',{headers:{Authorization:authorization,apikey:env('SUPABASE_ANON_KEY') || ''},signal:AbortSignal.timeout(5000)})
      if(!auth.ok) return reply(401,'Invalid session','UNAUTHENTICATED')
      const user=await auth.json()
      if(!user.id) return reply(401,'Invalid session','UNAUTHENTICATED')
      const now=clock()
      for(const [id,b] of buckets) if(now-b.time>60000)buckets.delete(id)
      const bucket=buckets.get(user.id) || {time:now,count:0}
      buckets.set(user.id,bucket)
      if(++bucket.count>30) return reply(429,'Too many searches','RATE_LIMITED')
      const raw=await req.text()
      if(raw.length>1024) return reply(413,'Request too large','INVALID_INPUT')
      let body
      try{body=JSON.parse(raw)}catch{return reply(400,'Invalid JSON','INVALID_INPUT')}
      if(!body || typeof body!=='object' || Array.isArray(body)) return reply(400,'Invalid JSON object','INVALID_INPUT')
      const provider=body.provider || 'kakao',reverse=body.action==='reverse'
      if(!['kakao','geoapify'].includes(provider) || body.action && body.action!=='reverse') return reply(400,'Invalid provider/action','INVALID_INPUT')
      const query=typeof body.query==='string'?body.query.trim():''
      if(reverse ? provider!=='geoapify' || !point(body.latitude,body.longitude) : query.length<2 || query.length>80) return reply(400,'Invalid query or coordinates','INVALID_INPUT')
      const key=env(provider==='kakao'?'KAKAO_LOCAL_REST_API_KEY':'GEOAPIFY_API_KEY')
      if(!key) return reply(503,'Search is not configured',provider==='geoapify'?'GEOAPIFY_NOT_CONFIGURED':'KAKAO_NOT_CONFIGURED')
      const cacheKey=JSON.stringify([user.id,provider,reverse?body.latitude:query,reverse?body.longitude:null]),hit=cache.get(cacheKey)
      if(hit && hit.expires>now) return new Response(JSON.stringify(hit.data),{headers})
      const url=new URL(provider==='kakao'?'https://dapi.kakao.com/v2/local/search/keyword.json':'https://api.geoapify.com/v1/geocode/'+(reverse?'reverse':'autocomplete'))
      if(provider==='kakao'){url.searchParams.set('query',query);url.searchParams.set('size','8')}
      else {url.searchParams.set('apiKey',key);url.searchParams.set('format','json');url.searchParams.set('limit',reverse?'1':'8');if(reverse){url.searchParams.set('lat',String(body.latitude));url.searchParams.set('lon',String(body.longitude))}else url.searchParams.set('text',query)}
      const upstream=await fetcher(url.toString(),{headers:provider==='kakao'?{Authorization:'KakaoAK '+key}:{},signal:AbortSignal.timeout(8000)})
      if(!upstream.ok) return reply(upstream.status===429?429:502,'Place provider unavailable',upstream.status===429?'RATE_LIMITED':'PROVIDER_UNAVAILABLE')
      const data=await upstream.json()
      const places=provider==='geoapify'?geoPlaces(data):(data.documents || []).filter(p=>p.x && p.y && point(Number(p.y),Number(p.x))).slice(0,8).map(p=>({
        id:'kakao:'+p.id,external:true,name:p.place_name,region:p.road_address_name || p.address_name,
        country:'KR',country_code:'KR',country_name:'대한민국',latitude:Number(p.y),longitude:Number(p.x),timezone:'Asia/Seoul',search_provider:'kakao',external_place_id:String(p.id),
      }))
      const result={places}
      cache.set(cacheKey,{data:result,expires:now+300000});if(cache.size>200)cache.delete(cache.keys().next().value)
      return new Response(JSON.stringify(result),{headers})
    }catch{return reply(502,'Search request failed','PROVIDER_UNAVAILABLE')}
  }
}
