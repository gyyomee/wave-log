import test from 'node:test'
import assert from 'node:assert/strict'
import {keepJournalDraft,readJournalDraft,clearJournalDraft} from '../src/journal/journalDraft.js'

test('reopening and refreshing reuse the exact saved request; one account cannot recover another request',()=>{
  const map=new Map()
  const storage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)}
  const pending={args:{p_request_id:'r',p_session_id:'r',p_create:true,p_session:{notes:'keep me'}},draft:{form:{notes:'keep me'}}}
  keepJournalDraft('a',null,pending,storage)
  assert.deepEqual(readJournalDraft('a',null,storage),pending)
  assert.equal(readJournalDraft('b',null,storage),null)
  assert.equal(readJournalDraft('a','edit-id',storage),null)
  clearJournalDraft('a',null,'unrelated',storage)
  assert.deepEqual(readJournalDraft('a',null,storage),pending)
  clearJournalDraft('a',null,'r',storage)
  assert.equal(readJournalDraft('a',null,storage),null)
})

test('atomic service commits via one RPC, rejects incomplete results, and accepts an exact read-only replay',async t=>{
  const actual=await import('../src/services/dataAccess.js')
  const args={p_request_id:'req',p_session_id:'s',p_create:true,p_session:{spot_id:'p',notes:'saved',board_name:null},
    p_conditions:{wave_height:null},p_spot:null,p_board:null,p_wetsuit:null}
  const success={request_id:'req',session:{id:'s',user_id:'owner',...args.p_session},
    conditions:{session_id:'s',wave_height:null},spot:{id:'p',user_id:'owner'},equipment:[],replayed:false}
  let response=success,calls=0,committed=false,dropResponse=false,owner='owner'
  const rpc=async(name,input)=>{
    assert.equal(name,'save_surf_journal');assert.deepEqual(input,args);calls++
    if(dropResponse){committed=true;throw new Error('connection lost')}
    return {data:response,error:null}
  }
  t.mock.module('../src/services/dataAccess.js',{namedExports:{...actual,authenticatedClient:async()=>({client:{rpc},userId:owner})}})
  const {saveAtomicJournal,journalWriteRejected,stageJournalSpot}=await import('../src/services/atomicJournal.js')
  assert.equal((await saveAtomicJournal('owner',args)).session.conditions.wave_height,null)
  for(const bad of [null,{...success,request_id:'wrong'},{...success,conditions:null},{...success,spot:{...success.spot,user_id:'other'}},
    {...success,session:{...success.session,notes:'not saved'}},{...success,equipment:[{}]}]){
    response=bad
    await assert.rejects(saveAtomicJournal('owner',args),{code:'MUTATION_UNCONFIRMED'})
  }
  dropResponse=true
  await assert.rejects(saveAtomicJournal('owner',args),e=>!journalWriteRejected(e))
  assert.equal(committed,true)
  dropResponse=false;response={...success,replayed:true}
  assert.equal((await saveAtomicJournal('owner',args)).replayed,true)
  const before=calls;owner='other'
  await assert.rejects(saveAtomicJournal('owner',args),{code:'AUTH_CHANGED'})
  assert.equal(calls,before)
  assert.equal(journalWriteRejected({code:'23514'}),true)
  assert.equal(journalWriteRejected({code:'PGRST202'}),true)
  assert.equal(journalWriteRejected({code:'MUTATION_UNCONFIRMED'}),false)
  assert.deepEqual(await stageJournalSpot([],null,' New Beach ',null,{timezone:'Asia/Seoul'},()=> 'new'),
    {spotId:'new',change:{action:'create',values:{name:'New Beach',timezone:'Asia/Seoul'}}})
  assert.deepEqual(await stageJournalSpot([{id:'old',name:'Beach'}],'old','Beach',
    {latitude:1,longitude:2,timezone:'Asia/Seoul'},{}),{spotId:'old',change:{action:'update',
    values:{latitude:1,longitude:2,region:undefined,country:undefined,timezone:'Asia/Seoul'}}})
})
