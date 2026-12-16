export const DRAFT_LIFETIME = 7 * 24 * 60 * 60 * 1000
let database
function open() {
  if (!database) database = new Promise((resolve, reject) => {
    const request = indexedDB.open('wave-log-offline', 1)
    let blocked = false
    request.onupgradeneeded = () => {
      const rows = request.result.createObjectStore('records', { keyPath: ['owner', 'kind', 'id'] })
      rows.createIndex('byOwner', ['owner', 'kind'])
    }
    request.onsuccess = () => {
      if (blocked) return request.result.close()
      request.result.onclose = () => { database = undefined }
      request.result.onversionchange = () => { request.result.close(); database = undefined }
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
    request.onblocked = () => { blocked = true; reject(new Error('Local database is blocked')) }
  }).catch(error => { database = undefined; throw error })
  return database
}

async function transact(mode, action) {
  const db = await open()
  return new Promise((resolve, reject) => {
    const tx = db.transaction('records', mode, mode==='readwrite' ? {durability:'strict'} : {})
    let value, failure
    tx.oncomplete = () => resolve(value)
    tx.onabort = () => reject(failure || tx.error || new Error('Local transaction aborted'))
    const abort = error => { failure = error; tx.abort() }
    try { action(tx.objectStore('records'), result => { value = result }, abort) }
    catch (error) { abort(error) }
  })
}

const key = (owner, kind, id) => [owner, kind, id]
const marker=(owner)=>'wave-log-device-data:'+owner
function markSaved(owner) {
  try { localStorage.setItem(marker(owner),'1') } catch { /* IndexedDB remains the source of truth. */ }
}
function read(owner, kind, id) {
  return transact('readonly', (rows, done) => {
    const request = rows.get(key(owner, kind, id))
    request.onsuccess = () => done(request.result)
  })
}
export async function listLocal(owner, kind) {
  return transact(kind === 'draft' ? 'readwrite' : 'readonly', (rows, done) => {
    const request = rows.index('byOwner').getAll([owner, kind])
    request.onsuccess = () => {
      const found = request.result
      if (kind !== 'draft') return done(found)
      const now = Date.now()
      for (const row of found) if (row.expires <= now) rows.delete(key(owner, kind, row.id))
      done(found.filter(row => !row.closed && row.expires > now))
    }
  })
}
export const readContext = (owner, id) => read(owner, 'context', id)
export const cacheContext = (owner, id, value) => transact('readwrite', rows =>
  rows.put({ owner, kind: 'context', id, value, updated: Date.now() }))

// Don't let a list fetch started before another tab's mutation undo its cache patch.
export function cacheJournal(owner, change) {
  return transact('readwrite', (rows,done) => {
    const request=rows.get(key(owner,'context','journal'))
    request.onsuccess=()=>{
      const previous=request.result
      const deleted=new Set(previous?.deleted??[])
      let value=change.snapshot
      let version=previous?.version
      if (value) {
        if (change.version!==version) return done(false)
        value={...value,sessions:value.sessions.filter(row=>!deleted.has(row.id))}
      } else {
        const {spots=[],sessions=[]}=previous?.value??{}
        const saved=change.saved
        if(saved&&(deleted.has(saved.id)||sessions.some(row=>row.id===saved.id&&row.revision>saved.revision)))return done(false)
        if(change.deleted)deleted.add(change.deleted)
        const next=sessions.filter(s=>s.id!==(saved?.id??change.deleted))
        if (saved) next.push(saved)
        value={
          sessions:next.sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at)).slice(0,150),
          spots:saved?[...spots.filter(s=>s.id!==saved.spot.id),saved.spot]:spots,
        }
        version=crypto.randomUUID()
      }
      rows.put({owner,kind:'context',id:'journal',value,version,deleted:[...deleted],updated:Date.now()})
      done(true)
    }
  })
}

export async function storageMayBeCleared(owner) {
  let expected=false
  try {expected=localStorage.getItem(marker(owner))==='1'}catch{/* The storage hint is optional. */}
  return expected && !await read(owner,'context','device-data')
}
function matchesDraft(row, revision) {
  if (!row) return revision == null
  return !row.closed && row.expires > Date.now() && row.revision === revision
}

export async function putDraft(owner, id, value, revision) {
  const row=await transact('readwrite', (rows, done, fail) => {
    const request = rows.get(key(owner, 'draft', id))
    request.onsuccess = () => {
      const current = request.result
      if (!matchesDraft(current,revision))
        return fail(new Error('DRAFT_CHANGED'))
      rows.put({owner,kind:'context',id:'device-data'})
      if (current && JSON.stringify(current.value) === JSON.stringify(value)) return done(current)
      const updated = Date.now(), next = { owner, kind: 'draft', id, value, updated, expires: updated+DRAFT_LIFETIME,
        revision: (current?.revision ?? 0)+1 }
      rows.put(next)
      done(next)
    }
  })
  markSaved(owner)
  return row
}

export async function enqueue(owner, request, draftId, revision) {
  const outcome=await transact('readwrite', (rows, done, fail) => {
    const id = request.args.p_request_id??request.args.p_creation_id
    const add = () => {
      const requestRow = rows.get(key(owner, 'queue', id))
      requestRow.onsuccess = () => {
        if (requestRow.result) {
          if (JSON.stringify(requestRow.result.request) !== JSON.stringify(request)) fail(new Error('REQUEST_CHANGED'))
          return
        }
        const updated = Date.now()
        rows.add({ owner, kind: 'queue', id, request, updated, attempts: 0, next: 0, state: 'queued' })
        if(request.replaces) {
          const previous=rows.get(key(owner,'queue',request.replaces))
          previous.onsuccess=()=>{
            const entry=previous.result
            if(!entry || entry.state!=='action' || !['PWL06','PWL07'].includes(entry.code) ||
              entry.request.args.p_session_id!==request.args.p_session_id) return fail(new Error('DRAFT_CHANGED'))
            rows.delete(key(owner,'queue',request.replaces))
          }
        }
        rows.put({owner,kind:'context',id:'device-data'})
        done(true)
      }
    }
    if (!draftId) return add()
    const current = rows.get(key(owner, 'draft', draftId))
    current.onsuccess = () => {
      const row = current.result
      if (!matchesDraft(row,revision) || row?.value?.cloudPending)
        return fail(new Error('DRAFT_CHANGED'))
      rows.put({ owner, kind: 'draft', id: draftId, closed: true, expires: Date.now()+DRAFT_LIFETIME })
      add()
    }
  })
  markSaved(owner)
  return outcome
}

export function updateQueue(owner, id, metadata) {
  return transact('readwrite', rows => {
    const request = rows.get(key(owner, 'queue', id))
    request.onsuccess = () => {
      const row = request.result
      if (!row) return
      if (!metadata) rows.delete(key(owner, 'queue', id))
      else rows.put({ ...row, attempts: metadata.attempts, next: metadata.next, state: metadata.state, code: metadata.code })
    }
  })
}

export function removeDraft(owner, id, revision) {
  return transact('readwrite', (rows, done, fail) => {
    const request = rows.get(key(owner, 'draft', id))
    request.onsuccess = () => {
      if (request.result?.revision !== revision) return fail(new Error('DRAFT_CHANGED'))
      rows.put({ owner, kind: 'draft', id, closed: true, expires: Date.now()+DRAFT_LIFETIME })
      done(true)
    }
  })
}

export async function requestDurability() {
  try { return await navigator.storage?.persist?.() === true } catch { return false }
}
