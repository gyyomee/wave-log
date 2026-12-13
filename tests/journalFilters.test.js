import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'vite'
import {readFile} from 'node:fs/promises'
import {createElement} from 'react'
import {renderToStaticMarkup} from 'react-dom/server'

test('journal toolbar keeps accessible labels and combines actual spot ID, normalized board and sort',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Filters,listJournalSessions}=await server.ssrLoadModule('/src/journal/JournalFilters.jsx')
    const session=(id,spot_id,board_name,day)=>({id,spot_id,board_name,started_at:'2026-12-0'+day+'T00:00:00Z'})
    const rows=[session(1,'a',' Z ',3),session(2,'b','Z',4),session(3,'a','A',1),session(4,'a','Z',2)]
    const ids=(spot,board,sort)=>listJournalSessions(rows,spot,board,sort).map(r=>r.id)
    assert.deepEqual(ids('a','z','date'),[1,4])
    assert.deepEqual(ids('a','','board'),[3,1,4])
    assert.deepEqual(ids('a','','date'),[1,4,3])
    const long='긴스팟보드이름'.repeat(40)
    const html=renderToStaticMarkup(createElement(Filters,{spots:[{id:'a',label:long},{id:'b',label:long}],boards:[long],spot:'',board:'',sort:'date'}))
    for(const label of ['기록 필터','전체 스팟','전체 보드','최신순','서핑보드순'])assert.ok(html.includes(label))
    assert.match(html,/<option value="a">.*<option value="b">/)
    assert.equal((html.match(/<select/g)||[]).length,3)
    const css=await readFile(new URL('../src/journal/journal.css',import.meta.url),'utf8')
    assert.match(css,/\.journal-list-filters \{[^}]*flex-wrap: wrap/)
    assert.match(css,/\.journal-list-filters select \{[^}]*width: 100%; min-width: 0; min-height: 44px/)
  }finally{await server.close()}
})
