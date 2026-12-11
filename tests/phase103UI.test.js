import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
import {readFileSync} from 'node:fs'

test('statistics cards and desktop table share every formatted metric, row order, missing and zero values',async()=>{
 const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
 try {
  const {StatisticsCards,StatisticsTable,statisticMetrics}=await server.ssrLoadModule('/src/journal/StatisticsSummary.jsx')
  const rows=[{id:'first',label:'매우 긴 해외 서핑 스팟과 보드 이름 '.repeat(8),count:3,hours:1.23456,overall:null,wave:0,windMs:12.34,windCount:3,windExcluded:1},{id:'second',label:'두 번째',count:1,hours:2,overall:4.125,wave:5}]
  const before=JSON.stringify(rows)
  const cards=renderToStaticMarkup(React.createElement(StatisticsCards,{rows}))
  const table=renderToStaticMarkup(React.createElement(StatisticsTable,{title:'스팟별',rows}))
  for(const html of [cards,table])assert.doesNotMatch(html,/평균 풍속|풍속 집계|풍속 평균|12\.34/)
  assert.doesNotMatch(cards,/<table/)
  assert.match(table,/<table/)
  const values=(html,tag)=>[...html.matchAll(new RegExp('<'+tag+'>(.*?)<\\/'+tag+'>','g'))].map(m=>m[1])
  assert.deepEqual(values(cards,'dd'),values(table,'td'))
  assert.equal(values(cards,'dd').length,rows.length*4)
  assert.deepEqual(statisticMetrics.map(m=>m.label),['기록 수','시간','평균 만족도','평균 파도 평점'])
  assert.equal((cards.match(/<h4>/g)||[]).length,2)
  for(const html of [cards,table]){assert.ok(html.indexOf(rows[0].label)<html.indexOf(rows[1].label));assert.match(html,/1.23h/);assert.match(html,/>-</);assert.match(html,/>0</)}
  assert.equal(JSON.stringify(rows),before)
 } finally {await server.close()}
})
test('notes remain under My Page, keep drafts mounted between pages and have no required titles',async()=>{
 const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
 try {
  const {default:Notes}=await server.ssrLoadModule('/src/notes/SurfNotes.jsx')
  const {default:MyPage}=await server.ssrLoadModule('/src/preferences/MyPage.jsx')
  const html=renderToStaticMarkup(React.createElement(Notes,{userId:'fixture'}))
  assert.match(html,/나의 서핑 노트/);assert.match(html,/달성 목표/);assert.match(html,/연습 포인트/);assert.doesNotMatch(html,/<textarea/)
  assert.doesNotMatch(html,/제목|태그|마감|사진|priority/)
  assert.match(html,/노트 불러오는 중/)
  assert.match(renderToStaticMarkup(React.createElement(MyPage,{})),/나의 서핑 노트/)
  const source=readFileSync('src/journal/Journal.jsx','utf8')
  assert.match(source,/hidden={page!=='notes'}/)
  assert.match(source,/<SurfNotes key={user.id} userId={user.id}/)
  const ui=readFileSync('src/notes/SurfNotes.jsx','utf8')
  assert.match(ui,/window.confirm/)
  assert.match(ui,/pending.current=true/)
  assert.match(ui,/note-completion/)
 }finally{await server.close()}
})
