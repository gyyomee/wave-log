import test from 'node:test'
import assert from 'node:assert/strict'
import {createSearchHandler} from '../supabase/functions/search-places/handler.js'
const origins=['http://localhost:5173','http://localhost:5174','http://127.0.0.1:5173','http://127.0.0.1:5174','https://example.github.io']
const config={PLACE_SEARCH_ALLOWED_ORIGINS:origins.join(','),SUPABASE_URL:'https://supabase.invalid',SUPABASE_ANON_KEY:'test-anon',KAKAO_LOCAL_REST_API_KEY:'test-kakao',GEOAPIFY_API_KEY:'test-geo'}
const request=(body={},origin=origins[0],method='POST',token='valid')=>new Request('https://function.invalid/search-places',{method,headers:{origin,...(token?{authorization:'Bearer '+token}:{}),'content-type':'application/json'},...(method==='OPTIONS'?{}:{body:JSON.stringify(body)})})
function handler({overrides={},providerStatus=200,authStatus=200,now=()=>1000}={}){
  const calls=[],env={...config,...overrides}
  const run=createSearchHandler({env:k=>env[k],clock:now,fetcher:async(value,opts)=>{
    const url=new URL(value);calls.push({url,opts})
    if(url.pathname==='/auth/v1/user')return Response.json({id:opts.headers.Authorization},{status:authStatus})
    if(providerStatus!==200)return new Response('',{status:providerStatus})
    return Response.json(url.hostname==='dapi.kakao.com'?{documents:[{id:'k',place_name:'만리포',address_name:'충남',x:'126.1',y:'36.7'}]}:{results:[{place_id:'g',name:'Sabang Beach',address_line2:'Baler, Aurora',country_code:'ph',country:'Philippines',lat:15.76,lon:121.57,timezone:{name:'Asia/Manila'}}]})
  }})
  return {run,calls}
}
test('CORS permits all configured local/Pages origins and OPTIONS never authenticates or calls a provider',async()=>{
  const {run,calls}=handler()
  for(const origin of origins){
    const r=await run(request({},origin,'OPTIONS',null))
    assert.equal(r.status,204);assert.equal(r.headers.get('Access-Control-Allow-Origin'),origin)
    assert.match(r.headers.get('Access-Control-Allow-Methods'),/POST/)
    for(const header of ['authorization','apikey','content-type','x-client-info'])assert.ok(r.headers.get('Access-Control-Allow-Headers').includes(header))
  }
  assert.equal(calls.length,0)
  const denied=await run(request({},'https://untrusted.invalid','OPTIONS'))
  assert.equal(denied.status,403);assert.equal(denied.headers.get('Access-Control-Allow-Origin'),null)
})
test('actual requests require validated auth, and every allowed-origin error includes CORS',async()=>{
  const {run,calls}=handler({authStatus:401})
  assert.equal((await run(request({query:'Bali'},origins[0],'POST',null))).status,401)
  const invalid=await run(request({query:'Bali'}))
  assert.equal(invalid.status,401);assert.equal(invalid.headers.get('Access-Control-Allow-Origin'),origins[0])
  assert.equal(calls.length,1)
})
test('Kakao remains default and Geoapify returns country, IANA timezone and provenance without secret exposure',async()=>{
  const {run,calls}=handler()
  const domestic=await (await run(request({query:'만리포'}))).json()
  assert.equal(domestic.places[0].timezone,'Asia/Seoul');assert.equal(domestic.places[0].search_provider,'kakao')
  const r=await run(request({query:'Sabang Beach',provider:'geoapify'})),text=await r.text(),data=JSON.parse(text)
  assert.equal(data.places[0].country_code,'PH');assert.equal(data.places[0].timezone,'Asia/Manila')
  assert.equal(data.places[0].external_place_id,'g')
  assert.ok(!text.includes('test-geo'))
  const url=calls.at(-1).url
  assert.equal(url.pathname,'/v1/geocode/autocomplete');assert.equal(url.searchParams.get('limit'),'8')
})
test('missing international key leaves domestic search working; rate limits and malformed input are explicit',async()=>{
  const {run}=handler({overrides:{GEOAPIFY_API_KEY:''}})
  const missing=await run(request({query:'Bali',provider:'geoapify'}))
  assert.equal(missing.status,503);assert.equal((await missing.json()).code,'GEOAPIFY_NOT_CONFIGURED')
  assert.equal((await run(request({query:'만리포'}))).status,200)
  for(const body of [null,[],{query:'x'},{query:'x'.repeat(81)},{provider:'other',query:'Bali'},{provider:'geoapify',action:'reverse',latitude:91,longitude:0}])assert.equal((await run(request(body))).status,400)
  const limited=await handler({providerStatus:429}).run(request({query:'Bali',provider:'geoapify'}))
  assert.equal(limited.status,429);assert.equal(limited.headers.get('Access-Control-Allow-Origin'),origins[0])
})
test('proxy caches per authenticated user; reverse search keeps selected coordinates and bounds upstream calls',async()=>{
  const {run,calls}=handler()
  await run(request({query:'Bali',provider:'geoapify'}));await run(request({query:'Bali',provider:'geoapify'}))
  assert.equal(calls.filter(c=>c.url.hostname==='api.geoapify.com').length,1)
  await run(request({query:'Bali',provider:'geoapify'},origins[0],'POST','second-user'))
  assert.equal(calls.filter(c=>c.url.hostname==='api.geoapify.com').length,2)
  await run(request({provider:'geoapify',action:'reverse',latitude:-8.123456,longitude:115.234567}))
  assert.equal(calls.at(-1).url.pathname,'/v1/geocode/reverse')
  assert.equal(calls.at(-1).url.searchParams.get('lat'),'-8.123456')
  let r
  for(let i=0;i<31;i++)r=await run(request({query:'Bali',provider:'geoapify'}))
  assert.equal(r.status,429)
})
