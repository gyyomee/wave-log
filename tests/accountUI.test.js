import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
import {spotGuidance} from '../src/journal/spotGuidance.js'
test('spot guidance is contextual, hides valid locations and does not invent overseas coordinates',()=>{
  for(const country_code of ['KR','PH','ID'])assert.equal(spotGuidance({spot:{latitude:0,longitude:0,country_code},name:'Beach',mode:'geoapify'}),'')
  assert.equal(spotGuidance({name:'만리포',mode:'kakao'}),'위치를 선택하면 파도 정보를 자동으로 불러올 수 있어요.')
  assert.equal(spotGuidance({name:'Bali',mode:'geoapify'}),'검색 결과를 선택하거나 지도에서 위치를 지정해 주세요.')
  assert.equal(spotGuidance({spot:{country_code:'KR'},name:'만리포',mode:'geoapify'}),'위치를 선택하면 파도 정보를 자동으로 불러올 수 있어요.')
  assert.equal(spotGuidance({spot:{country_code:'PH',timezone:'Asia/Manila'},name:'Baler',mode:'kakao'}),'검색 결과를 선택하거나 지도에서 위치를 지정해 주세요.')
  assert.equal(spotGuidance({name:'',mode:'geoapify'}),'')
  assert.equal(spotGuidance({name:'Bali',mode:'geoapify',locating:true}),'')
})
test('opening account management only renders, exposes both exports, and cannot submit unconfirmed deletion',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try{
    const {default:Management}=await server.ssrLoadModule('/src/preferences/AccountDataManagement.jsx')
    const html=renderToStaticMarkup(React.createElement(Management,{userId:'fixture',deleteAccount:()=>assert.fail('never on mount'),exportData:()=>assert.fail('never on mount')}))
    for(const text of ['JSON 내보내기','CSV 내보내기','회원 탈퇴','복구할 수 없습니다','탈퇴 확인'])assert.ok(html.includes(text))
    assert.match(html,/<button class="danger" disabled="">회원 탈퇴<\/button>/)
    assert.ok(!html.includes('마이페이지로'))
  }finally{await server.close()}
})
