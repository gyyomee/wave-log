import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createServer } from 'vite'
import { readFile } from 'node:fs/promises'

test('recommendation UI includes filters, unavailable/loading states, attribution, preference units and compact rows',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Recommendations,RecommendationResults}=await server.ssrLoadModule('/src/recommendations/Recommendations.jsx')
    const {PreferencesContext}=await server.ssrLoadModule('/src/preferences/PreferencesContext.jsx')
    const render=props=>renderToStaticMarkup(React.createElement(Recommendations,{sessions:[],spots:[],userId:'u',client:{load:async()=>({})},...props}))
    assert.match(render({loading:true}),/서핑 기록 불러오는 중/)
    assert.match(render({error:'fail'}),/기록을 모두 불러온 뒤/)
    assert.match(render({}),/일지를 남긴 스팟이 없습니다/)
    const spot={id:'s',user_id:'u',name:'Test',latitude:null,longitude:null}
    const html=render({spots:[spot],sessions:[{id:'one',spot_id:'s',user_id:'u',spot}]})
    assert.match(html,/저장된 위치가 없어/)
    assert.match(html,/추천순/);assert.match(html,/시간순/);assert.match(html,/Open-Meteo/)
    assert.match(html,/조석·물때 영향은 추천에 반영하지 않았습니다/)
    assert.equal((html.match(/스팟 현지 날짜/g)||[]).length,7)
    const row={location:{key:'s',name:'Long beach name',region:'Region'},sampled_at:'2026-11-23T00:00:00Z',date:'2026-11-23',time:'09:00',timezone:'Asia/Seoul',wave_height:1,wave_period:9,wind_speed:5,wind_direction:90,swell_direction:0,water_temperature:null,air_temperature:20,result:{label:'추천',status:'recommended',support:5,mode:'local',reasons:['과거 높은 평가를 남긴 파고와 비슷합니다.']}}
    const output=unit=>renderToStaticMarkup(React.createElement(PreferencesContext.Provider,{value:{unit}},React.createElement(RecommendationResults,{rows:[row]})))
    assert.match(output('kts'),/9.7 kts/);assert.match(output('m/s'),/5 m\/s/)
    for(const unit of ['kts','m/s']) {assert.doesNotMatch(output(unit),/평균 풍속|풍속 집계/);assert.match(output(unit),/풍속/);assert.match(output(unit),/풍향/);assert.match(output(unit),/90°/)}
    assert.match(output('kts'),/비교에 사용한 기록.*5.*회/)
    assert.doesNotMatch(output('kts'),/확률.*%|모델|API/)
    const css=await readFile(new URL('../src/recommendations/recommendations.css',import.meta.url),'utf8')
    assert.match(css,/@media\(max-width:600px\)/);assert.match(css,/minmax\(0,1fr\)/)
    const journal=await readFile(new URL('../src/journal/Journal.jsx',import.meta.url),'utf8')
    assert.match(journal,/\['journal','캘린더'\],\['recommendations','파도 추천'\],\['account','마이페이지'\]/)
  } finally {await server.close()}
})
