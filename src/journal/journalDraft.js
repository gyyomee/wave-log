const key=(userId,sessionId)=>'wave-log-journal-request:'+userId+':'+(sessionId??'new')

export function listLegacyJournalDrafts(owner,storage=globalThis.sessionStorage) {
  const prefix=key(owner,'')
  const sessions=[]
  for(let i=0;i<(storage?.length??0);i++){
    const name=storage.key(i)
    if(name?.startsWith(prefix))sessions.push(name.slice(prefix.length))
  }
  return sessions.map(id=>{
    const sessionId=id==='new'?null:id
    return {sessionId,request:readJournalDraft(owner,sessionId,storage)}
  }).filter(row=>row.request)
}

export function readJournalDraft(userId,sessionId,storage=globalThis.sessionStorage){
  const raw=storage?.getItem(key(userId,sessionId))
  if(raw==null)return null
  const draft=JSON.parse(raw)
  if(!draft?.args?.p_request_id || typeof draft.args.p_create!=='boolean' ||
      draft.args.p_create!==!sessionId || (sessionId&&draft.args.p_session_id!==sessionId))
    throw new Error('Invalid journal draft')
  return draft
}

export function keepJournalDraft(userId,sessionId,draft,storage=globalThis.sessionStorage){
  if(!storage)throw new Error('Session storage unavailable')
  storage.setItem(key(userId,sessionId),JSON.stringify(draft))
}

export function clearJournalDraft(userId,sessionId,requestId,storage=globalThis.sessionStorage){
  const current=readJournalDraft(userId,sessionId,storage)
  if(current?.args.p_request_id===requestId)storage.removeItem(key(userId,sessionId))
}
