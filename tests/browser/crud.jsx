// Synthetic data only: no network, backend credentials, or real records.
import React from 'react'
import {createRoot} from 'react-dom/client'
import {AuthContext} from '../../src/auth/AuthContext'
import Journal from '../../src/journal/Journal'
import {DataAccessError} from '../../src/services/dataAccess'
import '../../src/styles.css'
import '../../src/journal/journal.css'

const user={id:'journal-browser-fixture'}
const beach={id:'test-beach',user_id:user.id,name:'테스트 해변',country_code:'KR',timezone:'Asia/Seoul'}
const key='wave-log-crud-fixture'
const read=()=>JSON.parse(sessionStorage.getItem(key)||'{"rows":[],"receipts":[]}')
const write=state=>sessionStorage.setItem(key,JSON.stringify(state))
let lost=false
const data={
  listSpots:async()=>[beach],
  listSessions:async()=>read().rows,
  deleteSession:async id=>{
    if(document.querySelector('#fixture-delete-fail').checked)throw new DataAccessError('fixture','MUTATION_UNCONFIRMED')
    const state=read()
    write({...state,rows:state.rows.filter(row=>row.id!==id)})
    return {id,outcome:'deleted'}
  },
  conditions:{getConditions:async id=>read().rows.find(row=>row.id===id)?.conditions??null,listMarine:async()=>[],
    fetchConditionSnapshot:async()=>({hourly:[],values:{},errors:[]})},
  spotSearch:async()=>[],
  persist:async (_,args)=>{
    const state=read(),prior=state.receipts.includes(args.p_request_id)
    if(prior)return {session:state.rows.find(row=>row.id===args.p_session_id),spot:beach,equipment:[],replayed:true}
    if(document.querySelector('#fixture-save-fail').checked)throw new DataAccessError('fixture','23514')
    const session={...args.p_session,id:args.p_session_id,user_id:user.id,spot:beach,
      conditions:{...args.p_conditions,session_id:args.p_session_id}}
    write({rows:[session,...state.rows.filter(row=>row.id!==session.id)],receipts:[...state.receipts,args.p_request_id]})
    if(document.querySelector('#fixture-save-lost').checked&&!lost){lost=true;throw new Error('fixture: response lost')}
    return {session,spot:beach,equipment:[],replayed:false}
  },
}
createRoot(document.getElementById('root')).render(<AuthContext.Provider value={{user}}>
  <aside className="journal-shell">
    <label><input id="fixture-save-fail" type="checkbox"/> 저장 실패 모의</label>
    <label><input id="fixture-save-lost" type="checkbox"/> 응답 유실 모의</label>
    <label><input id="fixture-delete-fail" type="checkbox"/> 삭제 미확정 모의</label>
  </aside>
  <Journal data={data}/>
</AuthContext.Provider>)
