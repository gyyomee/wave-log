// Isolated UI fixture: synthetic notes only; no Supabase or external API calls.
import React,{useState} from 'react'
import {createRoot} from 'react-dom/client'
import JournalHeader from '../../src/components/JournalHeader'
import MyPage from '../../src/preferences/MyPage'
import SurfNotes from '../../src/notes/SurfNotes'
import Statistics from '../../src/journal/Statistics'
import JournalFilters,{listJournalSessions} from '../../src/journal/JournalFilters'
import {boardNames} from '../../src/journal/suggestions'
import '../../src/styles.css'
import '../../src/journal/journal.css'

const params=new URLSearchParams(location.search)
const deletionTest=params.has('deletion')
const compact=params.has('compact')||deletionTest
const storageKey=deletionTest?'wave-log-deletion-fixture':compact?'wave-log-compact-notes-fixture':'wave-log-phase103-fixture'
const sampleNotes=compact?['goal','practice'].flatMap(category=>Array.from({length:14},(_,i)=>({
 id:category+'-'+i,user_id:'fixture',category,is_completed:i>11,
 content:i===4?'긴 메모 첫 줄\n두 번째 줄도 보존\n'+('공백없는긴내용'.repeat(10)):(category==='goal'?'컷백 목표 ':'시선 연습 ')+(i+1),
 created_at:new Date(Date.UTC(2026,11,12,0,0,14-i)).toISOString(),
}))):[]
const read=()=>JSON.parse(sessionStorage.getItem(storageKey)||JSON.stringify(sampleNotes))
const write=rows=>sessionStorage.setItem(storageKey,JSON.stringify(rows))
let calls=0
const api={
 async listNotes(){return read()},
 async createNote(userId,input){
  calls++
  await new Promise(resolve=>setTimeout(resolve,200))
  if(input.content==='오류 테스트')throw Error('fixture failure')
  const note={...input,id:crypto.randomUUID(),user_id:userId,created_at:new Date().toISOString(),updated_at:new Date().toISOString()}
  write([...read(),note]);return note
 },
 async updateNote(userId,id,input){const row={...read().find(n=>n.id===id),...input,updated_at:new Date().toISOString()};write(read().map(n=>n.id===id?row:n));return row},
 async deleteNote(userId,id){write(read().filter(n=>n.id!==id));return{id}},
}
const staleApi={...api,async listNotes(){return sampleNotes}}
const zeroApi={...api,async deleteNote(){return null}}
const failedApi={...api,async deleteNote(){throw new Error('test network failure')}}
const longName='인도네시아 발리 남부 매우 긴 이름의 서핑 스팟 '.repeat(4)
const spots=[{id:'test',name:longName,country_code:'ID',timezone:'Asia/Makassar'}]
const sessions=Array.from({length:3},(_,i)=>({id:'s'+i,spot_id:'test',spot:spots[0],session_timezone:'Asia/Makassar',started_at:'2026-12-0'+(i+1)+'T00:00:00Z',ended_at:'2026-12-0'+(i+1)+'T02:30:00Z',board_name:'길고 공백없는보드이름'.repeat(14),overall_rating:4,wave_rating:i+3,crowd_level:2,conditions:{wind_speed:10,manual_fields:['wind_speed']}}))
function Fixture(){
 const [page,setPage]=useState('account')
 const [mode,setMode]=useState('normal')
 const [spot,setSpot]=useState(''),[board,setBoard]=useState(''),[sort,setSort]=useState('date')
 return <div className="journal-shell"><JournalHeader/><nav className="journal-nav" aria-label="메인 메뉴">{[['journal','캘린더'],['recommendations','파도 예보'],['account','마이페이지']].map(([key,label])=><button key={key} onClick={()=>setPage(key)} aria-current={key==='account'&&['account','notes','statistics'].includes(page)?'page':undefined}>{label}</button>)}</nav><main className="journal-content"><p className="condition-note">격리된 가상 자료 · 운영 데이터와 연결되지 않음 · 노트 생성 요청 {calls}회</p>
 {deletionTest&&<label>삭제 테스트<select value={mode} onChange={e=>setMode(e.target.value)}><option value="normal">정상</option><option value="zero">삭제된 행 없음</option><option value="failed">연결 실패</option><option value="stale">이전 목록 응답</option></select></label>}
 <div hidden={page!=='notes'}><SurfNotes userId="fixture" api={{normal:api,zero:zeroApi,failed:failedApi,stale:staleApi}[mode]}/></div>
 {page==='account'?<MyPage nickname="검증용 서퍼" onNotes={()=>setPage('notes')} onStatistics={()=>setPage('statistics')}/>:
 page==='statistics'?<Statistics sessions={sessions} spots={spots}/>:page==='notes'?null:page==='journal'?<>
   <JournalFilters spots={spots.map(s=>({...s,label:s.name}))} boards={boardNames(sessions)} spot={spot} board={board} sort={sort} onSpot={setSpot} onBoard={setBoard} onSort={setSort}/>
   <output>{listJournalSessions(sessions,spot,board,sort).length}개 기록</output>
 </>:<p>검증용 화면</p>}
 </main></div>
}
createRoot(document.getElementById('root')).render(<Fixture/>)
