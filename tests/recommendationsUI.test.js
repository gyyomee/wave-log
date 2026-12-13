import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
import {readFile} from 'node:fs/promises'

test('forecast-first page exposes domestic/global search even if user has no records or history fails',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Recommendations}=await server.ssrLoadModule('/src/recommendations/Recommendations.jsx')
    const render=props=>renderToStaticMarkup(React.createElement(Recommendations,{sessions:[],spots:[],userId:'u',...props}))
    for(const props of [{},{loading:true},{error:'fail'}]){
      const html=render(props)
      for(const text of ['파도 예보','장소를 검색','국내','해외','지도에서 위치 지정','Open-Meteo','CC BY 4.0'])assert.ok(html.includes(text),text)
      assert.match(html,/role="combobox"/)
      assert.doesNotMatch(html,/일지를 남긴 스팟이 없습니다/)
    }
    const spot={id:'s',user_id:'u',name:'기록한 해변',latitude:34,longitude:127}
    assert.match(render({spots:[spot],sessions:[{id:'one',spot_id:'s',user_id:'u',spot}]}),/기록한 해변/)
    const journal=await readFile(new URL('../src/journal/Journal.jsx',import.meta.url),'utf8')
    assert.match(journal,/\['journal','캘린더'\],\['recommendations','파도 예보'\],\['account','마이페이지'\]/)
    const source=await readFile(new URL('../src/recommendations/Recommendations.jsx',import.meta.url),'utf8')
    assert.doesNotMatch(source,/createSpot|createSession|setInterval/)
    assert.match(source,/loadTransient/)
  } finally {await server.close()}
})

test('compact forecast separates general assessment from expanded details and displays both wind units',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {ForecastConditions,assessedSlots}=await server.ssrLoadModule('/src/recommendations/ForecastConditions.jsx')
    const {PreferencesContext}=await server.ssrLoadModule('/src/preferences/PreferencesContext.jsx')
    const samples=[
      {sampled_at:'2026-11-23T00:00:00Z',time:'09:00',wave_height:1,wave_period:9,wind_speed_kn:10,wind_direction:90,swell_direction:0},
      {sampled_at:'2026-11-23T03:00:00Z',time:'12:00',wave_height:null,wave_period:null,wind_speed_kn:0},
    ]
    const location={latitude:0,longitude:0}
    const coast={status:'estimated',coordinates:location,source:{name:'OSM'},seawardBearing:90,scoringEligible:false}
    const rows=assessedSlots(samples,samples,location,coast)
    rows[0].personal={preference:'high'}
    rows[0].environment={...rows[0].environment,status:'poor',label:'불리'}
    const render=unit=>renderToStaticMarkup(React.createElement(PreferencesContext.Provider,{value:{unit}},React.createElement(ForecastConditions,{rows,selected:rows[0].sampled_at,date:'2026-11-23',timezone:'Asia/Seoul'})))
    assert.match(render('kts'),/10 kts/);assert.match(render('m/s'),/5.1 m\/s/)
    assert.equal((render('kts').match(/<circle/g)||[]).length,1)
    assert.doesNotMatch(render('kts'),/<line |NaN|Infinity|평균 풍속|풍속 집계/)
    for(const text of ['평가 정보 부족','일반 환경 평가','너울 · 풍파','수온','기온','90°','0 kts','온쇼어 추정','추정 방향은 환경 점수에 반영하지 않습니다.','실제 해변 노출을 뜻하지 않습니다.'])assert.ok(render('kts').includes(text),text)
    assert.match(render('m/s'),/온쇼어 추정/)
    assert.equal((render('kts').match(/온쇼어 추정/g)||[]).length,1)
    assert.match(render('kts'),/<table class="forecast-table">/)
    assert.match(render('kts'),/환경 불리<\/strong><small class="forecast-preference">내 선호도 높음/)
    assert.match(render('kts'),/내 선호도 분석 부족/)
    assert.doesNotMatch(render('kts'),/\(표시된 예보 시각 기준\)/)
    assert.match(render('kts'),/해상 유의파고 추이/)
    assert.match(render('kts'),/2026-11-23 · Asia\/Seoul/)
    assert.match(render('kts'),/<text[^>]*>0<\/text>/)
    assert.match(render('kts'),/aria-label="09:00 · 1 m" aria-pressed="true"/)
    assert.match(render('kts'),/<output[^>]*><time[^>]*>09:00<\/time> · <strong>1 m<\/strong>/)
    const {WaveTrend,trendGeometry}=await server.ssrLoadModule('/src/recommendations/WaveTrend.jsx')
    assert.match(renderToStaticMarkup(React.createElement(WaveTrend,{rows:[rows[1]]})),/표시할 파고 값이 없습니다/)
    const times=Array.from({length:8},(_,i)=>({...rows[0],sampled_at:new Date(Date.parse(rows[0].sampled_at)+i*10800000).toISOString()}))
    const narrow=trendGeometry(times,320),wide=trendGeometry(times,620)
    assert.equal(narrow.points.length,wide.points.length)
    assert.ok(narrow.labels.length<wide.labels.length)
    assert.ok(narrow.labels.slice(1).every((point,i)=>point.x-narrow.labels[i].x>=54))
  } finally {await server.close()}
})

test('historical comparisons show limited vs eligible counts, actual values, both ratings and missing wind',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {HistoricalMatches}=await server.ssrLoadModule('/src/recommendations/PersonalForecast.jsx')
    const {PreferencesContext}=await server.ssrLoadModule('/src/preferences/PreferencesContext.jsx')
    const row={sampled_at:'2026-11-23T00:00:00Z',time:'09:00',wave_height:1.25,wave_period:9,wind_speed_kn:10}
    const matches=[
      {local:true,windCompared:true,sample:{id:'a',date:'2026-10-01',spotName:'첫 해변',board:'롱보드',rating:5,values:{wave_height:.85,wave_period:8,wind_speed:5}}},
      {local:false,windCompared:false,sample:{id:'b',date:'2026-10-02',spotName:'다른 해변',rating:1,values:{wave_height:1.3,wave_period:11,wind_speed:null}}},
    ]
    const render=(unit,total)=>renderToStaticMarkup(React.createElement(PreferencesContext.Provider,{value:{unit}},
      React.createElement(HistoricalMatches,{row,rows:[row],result:{matchCounts:{total,sameSpot:1,crossSpot:total-1},matches},onOpenSession(){}})))
    const html=render('kts',12)
    for(const text of ['유사 기록 12개 중 2개 표시','같은 스팟 1개','다른 스팟 11개','파도 평점 5/5','파도 평점 1/5','0.85 m','1.25 m','11 s','풍속 비교 제외','9.7 kts','10 kts','<dd>-</dd>','롱보드','09:00'])assert.ok(html.includes(text),text)
    assert.match(render('m/s',2),/유사한 과거 기록 2개/)
    assert.match(render('m/s',2),/5 m\/s/)
  }finally{await server.close()}
})

test('wave settings uses the new Korean title and an editable form while saving is unavailable',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Settings}=await server.ssrLoadModule('/src/preferences/WaveRangeControl.jsx')
    const html=renderToStaticMarkup(React.createElement(Settings,{userId:'fixture'}))
    assert.match(html,/<h3>선호 파도<\/h3>/)
    assert.match(html,/<fieldset><div/)
    assert.match(html,/<button type="submit" disabled="">범위 저장/)
    assert.match(html,/최소 파고 \(m\)/);assert.match(html,/최대 파고 \(m\)/)
  }finally{await server.close()}
})
