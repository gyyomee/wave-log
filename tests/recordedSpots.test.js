import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
import {recordedSpots,recordedSpotSelection} from '../src/journal/recordedSpots.js'

const spots=[
  {id:'a',user_id:'owner',name:'양양 죽도',region:'양양',country:'대한민국'},
  {id:'unused',user_id:'owner',name:'양양 죽도',region:'양양'},
  {id:'b',user_id:'owner',name:'양양 죽도',region:'별도 저장 지역'},
  {id:'new',user_id:'owner',name:'새 스팟'},
  {id:'private',user_id:'other',name:'비공개 스팟'},
]
const session=(id,spot_id,user_id='owner')=>({id,spot_id,user_id})
const ids=rows=>rows.map(s=>s.id)

test('recorded spots use saved owner session FKs, excluding unused namesakes and unsaved drafts',()=>{
  const sessions=[session('s1','a'),session('s2','a'),session(null,'new')]
  const before=JSON.stringify({spots,sessions})
  const result=recordedSpots(spots,sessions,'owner')
  assert.deepEqual(ids(result),['a'])
  assert.equal(result[0].label,'양양 죽도')
  assert.equal(JSON.stringify({spots,sessions}),before)
  assert.deepEqual(recordedSpots(spots,[],'owner'),[])
})

test('two used same-name spots remain distinct, preserve input order and use only saved location metadata',()=>{
  const sessions=[session('s1','a'),session('s2','b')]
  const result=recordedSpots(spots,sessions,'owner')
  assert.deepEqual(ids(result),['a','b'])
  assert.equal(result[0].label,'양양 죽도 · 양양 · 대한민국')
  assert.equal(result[1].label,'양양 죽도 · 별도 저장 지역')
  assert.deepEqual(ids(recordedSpots([...spots].reverse(),sessions,'owner')),['b','a'])
  const ambiguous=recordedSpots(spots.map(s=>({...s,region:null,country:null})),sessions,'owner')
  assert.equal(new Set(ambiguous.map(s=>s.label)).size,2)
  assert.ok(ambiguous.every(s=>s.label.includes('위치 미등록')))
  assert.equal(recordedSpotSelection('b',result),'b')
})

test('create, last-delete and spot reassignment refresh eligibility and reset a removed selection to all spots',()=>{
  const initial=[session('s1','a'),session('s2','a')]
  assert.deepEqual(ids(recordedSpots(spots,initial.slice(1),'owner')),['a'])
  assert.deepEqual(ids(recordedSpots(spots,[],'owner')),[])
  assert.equal(recordedSpotSelection('a',recordedSpots(spots,[],'owner')),'')
  const created=recordedSpots(spots,[...initial,session('new-record','new')],'owner')
  assert.deepEqual(ids(created),['a','new'])
  assert.equal(recordedSpotSelection('a',created),'a')
  const reassigned=recordedSpots(spots,[session('s1','b')],'owner')
  assert.deepEqual(ids(reassigned),['b'])
  assert.equal(recordedSpotSelection('a',reassigned),'')
  assert.equal(recordedSpotSelection('b',reassigned),'b')
})

test('other accounts, unauthenticated state and forged foreign spot references cannot populate the list',()=>{
  const sessions=[session('s1','a'),session('other','new','other'),session('private-record','private','other'),session('forged','private')]
  assert.deepEqual(ids(recordedSpots(spots,sessions,'owner')),['a'])
  assert.deepEqual(ids(recordedSpots(spots,sessions,'other')),['private'])
  assert.deepEqual(recordedSpots(spots,sessions,null),[])
  assert.deepEqual(recordedSpots(spots,[session('wrong-id','unknown')],'owner'),[])
})

test('calendar renders the Korean heading and keeps native selection, full spot search and account keyed mounting',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Journal}=await server.ssrLoadModule('/src/journal/Journal.jsx')
    const {AuthContext}=await server.ssrLoadModule('/src/auth/AuthContext.jsx')
    const html=renderToStaticMarkup(React.createElement(AuthContext.Provider,{value:{user:{id:'owner'}}},React.createElement(Journal)))
    assert.match(html,/<h2>서핑 기록<\/h2>/)
    assert.doesNotMatch(html,/서핑 저널/)
    assert.match(html,/>캘린더<\/button>/)
    assert.match(html,/<select[^>]*><option value="" selected="">전체 스팟<\/option>/)
    const source=readFileSync('src/journal/Journal.jsx','utf8')
    assert.match(source,/recordedSpots\(spots,sessions,user.id\)/)
    assert.match(source,/\[spots,sessions,user.id\]/)
    assert.match(source,/setFilter\(activeFilter\)/)
    assert.match(source,/<SessionForm[^\n]*spots={spots}/)
    assert.match(source,/<JournalFilters spots={recorded}/)
    assert.match(source,/<SpotFilter spots={recorded}/)
    assert.match(readFileSync('src/journal/JournalFilters.jsx','utf8'),/spots.map\(s=><option key={s.id} value={s.id}>{s.label}/)
    assert.match(readFileSync('src/App.jsx','utf8'),/<Journal key={user.id}/)
  }finally{await server.close()}
})
