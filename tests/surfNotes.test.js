import test from 'node:test'
import assert from 'node:assert/strict'
import {noteContent,sortNotes,noteError,noteCategories,visibleNotes,withoutDeletedNotes} from '../src/notes/noteModel.js'
import {journalRoute} from '../src/journal/useJournalRoute.js'

test('notes have exactly two categories, preserve multiline text and reject blank/oversize content',()=>{
  assert.deepEqual(Object.keys(noteCategories),['goal','practice'])
  for(const text of ['', ' \n\t', '\u00a0\u3000\ufeff'])assert.throws(()=>noteContent(text),/입력/)
  assert.throws(()=>noteContent('가'.repeat(4001)),/4,000/)
  assert.equal(noteContent('🌊'.repeat(4000)).length,8000)
  const content='  첫 줄\n\n둘째 줄  '
  assert.equal(noteContent(content),content)
  assert.deepEqual(journalRoute({page:'notes'}),{page:'notes'})
  assert.match(noteError({code:'42P01'}),/저장소가 아직/)
  assert.match(noteError({code:'AUTH_CHANGED'}),/로그인/)
  assert.doesNotMatch(noteError(Error('private server details')),/private/)
})
test('both categories stay active-first and newest-first without dropping completed notes or editing drafts',()=>{
  const rows=[
    {id:'a',category:'goal',is_completed:true,created_at:'2026-12-10'},
    {id:'b',category:'goal',is_completed:false,created_at:'2026-12-08'},
    {id:'c',category:'goal',is_completed:false,created_at:'2026-12-09'},
    {id:'d',category:'practice',is_completed:false,created_at:'2026-12-09'},
    {id:'e',category:'practice',is_completed:false,created_at:'2026-12-10'},
    {id:'f',category:'practice',is_completed:true,created_at:'2026-12-11'},
  ],before=JSON.stringify(rows)
  assert.deepEqual(sortNotes(rows,'goal').map(n=>n.id),['c','b','a'])
  const practice=sortNotes(rows,'practice')
  assert.deepEqual(practice.map(n=>n.id),['e','d','f'])
  assert.deepEqual(visibleNotes(practice,false).map(n=>n.id),['e','d'])
  assert.deepEqual(visibleNotes(practice,true).map(n=>n.id),['e','d','f'])
  assert.deepEqual(visibleNotes(practice,false,'f').map(n=>n.id),['e','d','f'])
  assert.equal(JSON.stringify(rows),before)
})
test('notes CRUD reloads saved values, paginates, rejects owner fields and requires current user (mocked)',async t=>{
  const actual=await import('../src/services/dataAccess.js')
  let user='a',next=1,deleteResponse,updateResponse
  const records=[{id:'b-private',user_id:'b',category:'practice',content:'private',is_completed:false,created_at:'2026-12-01'}]
  const queries=[]
  const client={from(table){
    assert.equal(table,'surf_notes')
    let method='read',input,one=false,cursor=null
    const filters=[]
    const q={
      select(fields){if(method==='delete')assert.equal(fields,'id');return q},eq(key,value){filters.push([key,value]);return q},
      order(key){assert.equal(key,'id');return q},limit(n){assert.equal(n,250);return q},
      gt(key,value){assert.equal(key,'id');cursor=value;return q},
      insert(value){method='insert';input=value;return q},
      update(value){method='update';input=value;return q},
      delete(){method='delete';return q},single(){one=true;return q},
      then(resolve){
        queries.push({method,filters})
        if(method==='delete'&&deleteResponse)return resolve(deleteResponse)
        if(method==='update'&&updateResponse)return resolve(updateResponse)
        let found=records.filter(row=>filters.every(([k,v])=>row[k]===v)&&(!cursor||row.id>cursor)).sort((a,b)=>a.id.localeCompare(b.id))
        if(method==='insert'){const row={id:'a'+next++,created_at:'2026-12-10',updated_at:'2026-12-10',is_completed:false,...input};records.push(row);found=[row]}
        if(method==='update')found.forEach(row=>Object.assign(row,input))
        if(method==='delete')found.forEach(row=>records.splice(records.indexOf(row),1))
        return resolve({data:structuredClone(one?found[0]:found.slice(0,2)),error:one&&!found.length?{message:'not found',code:'PGRST116'}:null})
      },
    };return q
  }}
  t.mock.module('../src/services/dataAccess.js',{namedExports:{...actual,authenticatedClient:async()=>{
    if(!user)throw new actual.DataAccessError('Sign in','UNAUTHENTICATED')
    return {client,userId:user}
  }}})
  const api=await import('../src/services/surfNotes.js')
  const goal=await api.createNote('a',{category:'goal',content:'목표\n두 줄'})
  const practice=await api.createNote('a',{category:'practice',content:'연습'})
  await api.createNote('a',{category:'goal',content:'추가 목표'})
  assert.equal((await api.listNotes('a')).length,3)
  await api.updateNote('a',goal.id,{content:'수정\n유지',is_completed:true})
  assert.equal((await api.listNotes('a')).find(n=>n.id===goal.id).is_completed,true)
  await api.updateNote('a',goal.id,{is_completed:false})
  assert.equal((await api.listNotes('a')).find(n=>n.id===goal.id).content,'수정\n유지')
  await api.updateNote('a',practice.id,{is_completed:true})
  await api.updateNote('a',practice.id,{content:'완료 후 내용 수정'})
  assert.equal((await api.listNotes('a')).find(n=>n.id===practice.id).is_completed,true)
  await api.updateNote('a',practice.id,{is_completed:false})
  assert.equal((await api.listNotes('a')).find(n=>n.id===practice.id).is_completed,false)
  for(const data of [null,{...goal,id:'wrong'},{...goal,is_completed:false}]){
    updateResponse={data,error:null}
    await assert.rejects(api.updateNote('a',goal.id,{is_completed:true}),{code:'MUTATION_UNCONFIRMED'})
  }
  updateResponse=undefined
  for(const data of [null,[],[{id:'different'}],[{id:practice.id},{id:practice.id}]]){
    deleteResponse={data,error:null}
    await assert.rejects(api.deleteNote('a',practice.id),e=>e.code==='NOTE_DELETE_UNCONFIRMED')
  }
  deleteResponse={data:null,error:{code:'42501',message:'denied'}}
  await assert.rejects(api.deleteNote('a',practice.id),e=>e.code==='42501')
  deleteResponse=undefined
  assert.equal((await api.deleteNote('a',practice.id)).id,practice.id)
  assert.equal((await api.listNotes('a')).length,2)
  for(const data of [{category:'other',content:'x'},{category:'goal',content:' '},{category:'practice',content:'x',is_completed:'yes'},{category:'goal',content:'x',user_id:'b'},{category:'goal',content:'x',created_at:'x'}])
    await assert.rejects(api.createNote('a',data),e=>e.code==='INVALID_INPUT')
  await assert.rejects(api.updateNote('a',goal.id,{user_id:'b'}),e=>e.code==='INVALID_INPUT')
  await assert.rejects(api.updateNote('a','b-private',{content:'forged'}),e=>e.code==='PGRST116')
  await assert.rejects(api.deleteNote('a','b-private'),e=>e.code==='NOTE_DELETE_UNCONFIRMED')
  assert.equal(records.find(n=>n.id==='b-private').content,'private')
  assert.ok(queries.filter(q=>q.method!=='insert').every(q=>q.filters.some(([k,v])=>k==='user_id'&&v==='a')))
  user='b';await assert.rejects(api.createNote('a',{category:'goal',content:'x'}),e=>e.code==='AUTH_CHANGED')
  await assert.rejects(api.deleteNote('a',goal.id),e=>e.code==='AUTH_CHANGED')
  user=null;await assert.rejects(api.listNotes('a'),e=>e.code==='UNAUTHENTICATED')
})

test('a late list snapshot cannot restore a confirmed deletion or drop unrelated notes',()=>{
  const old=[{id:'goal',category:'goal',is_completed:true},{id:'practice',category:'practice'}]
  const confirmed=new Set()
  const apply=()=>withoutDeletedNotes(old,confirmed)
  assert.deepEqual(apply(),old)
  confirmed.add('goal')
  assert.deepEqual(apply(),[old[1]])
  assert.equal(old.length,2)
  assert.deepEqual(withoutDeletedNotes(old,new Set()),old)
})
