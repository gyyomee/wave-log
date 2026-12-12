import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
import {readFileSync,statSync} from 'node:fs'

test('ocean header is brand-only and licensed assets stay local',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Header}=await server.ssrLoadModule('/src/components/JournalHeader.jsx')
    const html=renderToStaticMarkup(React.createElement(Header))
    assert.equal(html,'<header class="journal-header"><h1>Wave Log</h1></header>')
    assert.ok(statSync('src/assets/fonts/gamja-flower-headings.woff2').size<22000)
    assert.match(readFileSync('public/licenses/gamja-flower-OFL.txt','utf8'),/SIL OPEN FONT LICENSE/)
    assert.match(readFileSync('public/licenses/lucide-LICENSE.txt','utf8'),/ISC License/)
    assert.match(readFileSync('src/styles.css','utf8'),/font-display: swap/)
    assert.match(readFileSync('src/journal/journal.css','utf8'),/\.journal-content h3 \{ font-family: var\(--font-diary\)/)
    assert.doesNotMatch(readFileSync('src/preferences/waveRange.css','utf8'),/h3/)
    assert.match(readFileSync('src/assets/fonts/README.md','utf8'),/호시간대확인이필요한/)
  } finally {await server.close()}
})

test('ocean rows and detail preserve real values, overnight dates, notes and all marine fields',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Rows}=await server.ssrLoadModule('/src/journal/SessionRows.jsx')
    const {default:Detail}=await server.ssrLoadModule('/src/journal/SessionDetail.jsx')
    const session={id:'isolated',session_timezone:'Asia/Seoul',started_at:'2026-12-07T13:00:00Z',ended_at:'2026-12-07T17:00:00Z',
      spot:{name:'시험 해변'},board_name:'시험 보드',overall_rating:4,wave_rating:5,crowd_level:2,notes:'첫 줄\n둘째 줄',
      conditions:{wave_height:1.2,wave_period:9,swell_direction:90,wind_speed:5,wind_speed_unit:'kn',wind_direction:180,
        water_temperature:16,air_temperature:18,wetsuit:'4/3mm',tide_cycle_label:'조금',
        manual_fields:['wave_height','wind_speed'],api_values:{wave_height:{value:0.8}}}}
    const before=JSON.stringify(session)
    const rows=renderToStaticMarkup(React.createElement(Rows,{sessions:[session],open(){},showConditions:true}))
    for(const value of ['시험 해변','시험 보드','22:00','2026-12-08 02:00','1.2m','9s'])assert.ok(rows.includes(value),value)
    assert.doesNotMatch(rows,/<img|0.8m/)
    const detail=renderToStaticMarkup(React.createElement(Detail,{session,onEdit(){},onDelete(){},onReturn(){}}))
    for(const label of ['파고','파도 주기','스웰 방향','풍속','풍향','수온','기온','4/3mm','조금','4/5','5/5','2/5','첫 줄\n둘째 줄'])assert.ok(detail.includes(label),label)
    assert.equal((detail.match(/캘린더로 돌아가기/g)||[]).length,1)
    assert.equal((detail.match(/<h3>파도 정보/g)||[]).length,1)
    assert.match(detail,/수정<\/button>/);assert.match(detail,/삭제<\/button>/)
    assert.equal(JSON.stringify(session),before)
    const empty=renderToStaticMarkup(React.createElement(Detail,{session:{...session,conditions:null,board_name:null,notes:null}}))
    assert.match(empty,/미입력/);assert.match(empty,/메모가 없습니다/)
    assert.match(renderToStaticMarkup(React.createElement(Rows,{sessions:[],open(){}})),/아직 서핑 기록/)
  } finally {await server.close()}
})

test('calendar return keeps month, date and filters and mobile nav avoids wrapped labels',()=>{
  const source=readFileSync('src/journal/Journal.jsx','utf8')
  const handler=source.match(/function returnToCalendar\(\)\s*{([^}]+)}/)?.[1]
  assert.ok(handler)
  assert.match(handler,/journalScroll.restore\(\)/)
  assert.match(handler,/setView\('calendar'\)/)
  assert.doesNotMatch(handler,/setMonth|setDate|setFilter/)
  const css=readFileSync('src/journal/journal.css','utf8')
  assert.match(css,/\.journal-nav button { min-width: 0; padding: 10px 8px; white-space: nowrap;/)
})
