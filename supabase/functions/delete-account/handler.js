const defaultOrigins=['http://localhost:5173','http://localhost:5174','http://127.0.0.1:5173','http://127.0.0.1:5174','https://gyyomee.github.io']
const preflightCodes=['STORAGE_REVIEW_REQUIRED','SCHEMA_REVIEW_REQUIRED','IDENTITY_REVIEW_REQUIRED','DELETION_BUSY']
export function kakaoSubject(user) {
  const identities=user?.identities
  if(!Array.isArray(identities) || identities.length!==1 || identities[0].provider!=='kakao')return null
  const data=identities[0].identity_data || {},sub=data.sub ?? data.provider_id
  if(typeof sub!=='string' || !/^[0-9]+$/.test(sub))return null
  if(data.provider_id!=null && String(data.provider_id)!==sub)return null
  return sub
}
export function createDeletionHandler({env,createClient,fetcher=fetch,now=()=>Date.now(),uuid=()=>crypto.randomUUID()}) {
  return async request=>{
    const origin=request.headers.get('origin')
    const origins=(env('ACCOUNT_ALLOWED_ORIGINS') || defaultOrigins.join(',')).split(',').map(s=>s.trim())
    const allowed=origin && origins.includes(origin)
    const headers={'Vary':'Origin','Cache-Control':'no-store',...(allowed?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info'}:{})}
    const reply=(code,status=400)=>Response.json({code},{status,headers})
    if(!allowed)return reply('ORIGIN_DENIED',403)
    if(request.method==='OPTIONS')return new Response(null,{status:204,headers})
    if(request.method!=='POST')return reply('METHOD_NOT_ALLOWED',405)
    const token=/^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') || '')?.[1]
    if(!token)return reply('UNAUTHENTICATED',401)
    if(env('ACCOUNT_DELETION_ENABLED')!=='true')return reply('DELETION_DISABLED',503)
    const url=env('SUPABASE_URL'),anon=env('SUPABASE_ANON_KEY'),service=env('SUPABASE_SERVICE_ROLE_KEY'),kakaoKey=env('KAKAO_ADMIN_KEY')
    if(!url || !anon || !service || !kakaoKey)return reply('NOT_CONFIGURED',503)
    let body
    try {
      const raw=await request.text()
      if(raw.length>200)return reply('CONFIRM_REQUIRED')
      body=JSON.parse(raw)
    }catch{return reply('CONFIRM_REQUIRED')}
    if(!body || Object.keys(body).length!==1 || body.confirmation!=='회원 탈퇴')return reply('CONFIRM_REQUIRED')
    let user
    try {
      const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}})
      const {data,error}=await auth.auth.getUser(token)
      if(error || !data?.user)return reply('UNAUTHENTICATED',401)
      user=data.user
    }catch{return reply('UNAUTHENTICATED',401)}
    const signedIn=Date.parse(user.last_sign_in_at)
    if(!Number.isFinite(signedIn) || now()-signedIn>30*60*1000 || signedIn>now()+60000)return reply('REAUTH_REQUIRED',401)
    const subject=kakaoSubject(user)
    if(!subject)return reply('IDENTITY_REVIEW_REQUIRED',409)
    // Only a verified Auth identity supplies the account and Kakao IDs.
    let admin
    try {admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}})}catch{return reply('NOT_CONFIGURED',503)}
    const args={p_user_id:user.id,p_subject:subject,p_sign_in_at:user.last_sign_in_at,p_attempt:uuid()}
    const step=async p_step=>{
      const result=await admin.rpc('account_deletion_step',{...args,p_step})
      if(result.error)throw result.error
      return result.data
    }
    let unlinked
    try {unlinked=await step('begin');if(typeof unlinked!=='boolean')throw Error('SCHEMA_REVIEW_REQUIRED')}catch(error){
      return reply(preflightCodes.find(code=>error?.message===code) || 'SCHEMA_REVIEW_REQUIRED',409)
    }
    try {
      if(!unlinked){
        let response,data
        try {
          response=await fetcher('https://kapi.kakao.com/v1/user/unlink',{
            method:'POST',headers:{Authorization:'KakaoAK '+kakaoKey,'Content-Type':'application/x-www-form-urlencoded;charset=utf-8'},
            body:new URLSearchParams({target_id_type:'user_id',target_id:subject}),signal:AbortSignal.timeout(15000),
          })
          data=await response.json()
        }catch{return reply('UNLINK_FAILED',502)}
        const id=typeof data?.id==='string'?data.id:Number.isSafeInteger(data?.id)?String(data.id):null
        if(!response.ok || id!==subject)return reply('UNLINK_FAILED',502)
        try {if(await step('unlinked')!==true)throw Error('CHECKPOINT_FAILED')}catch{return reply('CHECKPOINT_FAILED',503)}
      }
      try {
        const {data,error}=await admin.auth.admin.deleteUser(user.id,false)
        if(error)return reply('AUTH_DELETE_FAILED',503)
        if(data?.user?.id!==user.id)return reply('DELETE_UNCERTAIN',503)
      }catch{return reply('DELETE_UNCERTAIN',503)}
      return Response.json({deleted:true},{headers})
    }finally{
      // An Auth delete also cascades this checkpoint. Release is best-effort only.
      try {await step('release')}catch{/* Preserve the lease until expiration on an uncertain result. */}
    }
  }
}
