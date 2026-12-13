import test from 'node:test'
import assert from 'node:assert/strict'
import {editableDraftEnvironment,remainingDraftTime} from '../src/journal/cloudDraftModel.js'
import {readJournalDraft,keepJournalDraft} from '../src/journal/journalDraft.js'

test('retention display uses server time and monotonic elapsed time',()=>{
  const server='2026-12-13T00:00:00Z',expiry='2026-12-20T00:00:00Z',hour=3600000
  assert.equal(remainingDraftTime(expiry,server),'7일 후 삭제')
  assert.equal(remainingDraftTime(expiry,server,4*24*hour),'3일 후 삭제')
  assert.equal(remainingDraftTime(expiry,server,166*hour),'2시간 후 삭제')
  assert.equal(remainingDraftTime(expiry,server,168*hour-1),'오늘 삭제 예정')
  assert.equal(remainingDraftTime(expiry,server,168*hour),null)
})
test('ordinary draft contains meaningful inputs and manual overrides, not transient weather',()=>{
  const state={wave_height:0,manual_fields:['wave_height'],wind_speed:9,api_values:{wind_speed:{value:9}},
    wetsuit:'4/3mm',condition_hourly:[{}],tide_events:[],condition_intervals:[{wave_height:3,manual_fields:['wave_height']},{}]}
  const draft=editableDraftEnvironment(state,{wave_rating:'modified'})
  assert.equal(draft.state.wave_height,0)
  assert.equal(draft.state.condition_intervals.length,1)
  assert.equal(draft.state.condition_hourly,undefined)
  assert.deepEqual(draft,editableDraftEnvironment({...state,wind_speed:12,api_values:{wind_speed:{value:12}},condition_hourly:[{new:true}]},{wave_rating:'modified'}))
})
test('old pending final requests are not subject to ordinary expiration',()=>{
  const map=new Map(),storage={getItem:key=>map.get(key)??null,setItem:(k,v)=>map.set(k,v)}
  const pending={args:{p_request_id:'r',p_session_id:'d',p_create:true,p_draft_id:'d',p_draft_revision:1},created:'2001-01-01T00:00:00Z'}
  keepJournalDraft('a',null,pending,storage)
  assert.deepEqual(readJournalDraft('a',null,storage),pending)
  assert.equal(readJournalDraft('b',null,storage),null)
})
