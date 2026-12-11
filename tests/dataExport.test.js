import test from 'node:test'
import assert from 'node:assert/strict'
import {fromKnots} from '../src/lib/windUnits.js'

test('complete own-data export paginates under a small server cap, preserves raw values and denies mixed owners',async t=>{
  const data={
    surf_spots:[{id:'p',user_id:'a',name:'테스트 스팟',country_code:'KR',timezone:'Asia/Seoul'}],
    surf_sessions:Array.from({length:5},(_,i)=>({id:'s'+i,user_id:'a',spot_id:'p',session_timezone:i===4?null:'Asia/Seoul',started_at:'2026-12-01T16:00:00Z',ended_at:'2026-12-01T17:00:00Z',notes:i===0?'=malicious,\n"quoted"':'한글',wave_rating:3})),
    surf_session_conditions:[
      {session_id:'s0',wind_speed:10,manual_fields:['wind_speed'],manual_origins:{wind_speed:{api:{value:4}}},condition_intervals:[{id:'manual',started_at:'2026-12-01T16:00Z',ended_at:'2026-12-01T17:00Z',wind_speed:12,manual_fields:['wind_speed']}],tide_events:[{type:'low',time:'01:30',height_cm:0}],owner_session:{user_id:'a'}},
      {session_id:'s1',wind_speed:4,api_values:{wind_speed:{value:4,unit:'m/s'}},owner_session:{user_id:'a'}},
      {session_id:'s2',wind_speed:8,owner_session:{user_id:'a'}},
    ],
    surf_session_marine_samples:[{id:'m',session_id:'s0',wave_height:0,data_model:'source-fixture',owner_session:{user_id:'a'}}],
    surf_notes:[{id:'n',user_id:'a',category:'goal',content:'목표\n다음 줄',is_completed:true}],
    user_equipment:[{id:'e',user_id:'a',name:'보드',is_active:false}],
    user_preferences:[{user_id:'a',wind_speed_unit:'kts'}],
  }
  let wrongOwner=false,sessionUser='a',queryFailure=false
  const calls=[]
  const client={auth:{getUser:async()=>({data:{user:{id:sessionUser,user_metadata:{nickname:'테스트',secret:'not exported'}}}})},from(table){
    let cursor=null,key,ownerField
    return {
      select(fields){calls.push([table,fields]);return this},
      eq(field,value){assert.equal(value,'a');ownerField=field;return this},
      order(field,opts){assert.equal(opts.ascending,true);key=field;return this},
      limit(n){assert.equal(n,250);return this},
      gt(field,value){assert.equal(field,key);cursor=value;return this},
      async then(resolve){
        assert.equal(ownerField,table.includes('conditions')||table.includes('samples')?'owner_session.user_id':'user_id')
        const rows=structuredClone(data[table].filter(r=>cursor===null || r[key]>cursor).slice(0,2))
        if(wrongOwner&&table==='surf_spots'&&rows[0])rows[0].user_id='b'
        return resolve({data:rows,error:queryFailure?{message:'offline'}:null})
      },
    }
  }}
  class DataAccessError extends Error{constructor(message,code){super(message);this.code=code}}
  t.mock.module('../src/services/dataAccess.js',{namedExports:{DataAccessError,authenticatedClient:async()=>({client,userId:'a'}),result:async q=>{const r=await q;if(r.error)throw Error('query failed');return r.data}}})
  const {exportMyData,exportCSV,csvCell,exportDocument}=await import('../src/services/dataExport.js')
  const before=JSON.stringify(data),doc=await exportMyData('a')
  assert.equal(doc.tables.surf_sessions.length,5)
  assert.deepEqual(doc.tables.surf_notes,data.surf_notes)
  assert.ok(calls.filter(c=>c[0]==='surf_sessions').length>=4,'continues until empty even when pages are capped below requested limit')
  assert.equal(JSON.stringify(data),before)
  assert.equal(doc.tables.surf_session_conditions[0].wind_speed,10)
  assert.equal(doc.tables.surf_session_conditions[0].condition_intervals[0].wind_speed,12)
  assert.equal(doc.tables.user_equipment[0].is_active,false)
  assert.equal(doc.tables.surf_session_marine_samples[0].wave_height,0)
  assert.equal(doc.journal_summary[0].wind_resolution.value,fromKnots(10))
  assert.equal(doc.journal_summary[1].wind_resolution.value,4)
  assert.equal(doc.journal_summary[2].wind_resolution.unit,'unknown')
  assert.equal(doc.journal_summary[2].wind_resolution.original_value,8)
  assert.equal(doc.journal_summary[0].local_date,'2026-12-02')
  assert.equal(doc.account.secret,undefined);assert.equal(doc.tables.surf_session_conditions[0].owner_session,undefined)
  const csv=exportCSV(doc)
  assert.ok(csv.startsWith('\uFEFF'));assert.ok(csv.includes('테스트 스팟'));assert.ok(csv.includes("'=malicious"))
  assert.equal(csvCell('a"b'),'"a""b"');assert.equal(csvCell(0),'"0"');assert.equal(csvCell(null),'""')
  for(const value of ['=1','+1','-1','@SUM(A1)','\t=1','\n=1'])assert.ok(csvCell(value).startsWith('"\''))
  wrongOwner=true;await assert.rejects(exportMyData('a'),e=>e.code==='EXPORT_OWNER_MISMATCH');wrongOwner=false
  await assert.rejects(exportMyData('b'),e=>e.code==='EXPORT_OWNER_MISMATCH')
  sessionUser='b';await assert.rejects(exportMyData('a'),e=>e.code==='EXPORT_OWNER_MISMATCH');sessionUser='a'
  queryFailure=true;await assert.rejects(exportMyData('a'),e=>e.code==='EXPORT_FAILED'&&!e.message.includes('query failed'))
  const empty=exportDocument({userId:'a',spots:[],sessions:[],conditions:[],marine:[],equipment:[],preferences:[]})
  assert.deepEqual(empty.journal_summary,[])
})
