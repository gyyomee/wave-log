import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const button=(root,name)=>root.getByRole('button',{name,exact:true})
const click=(root,name)=>button(root,name).click()
async function download(page,name) {
  const [file]=await Promise.all([page.waitForEvent('download'),click(page,name)])
  const contents=await readFile(await file.path(),'utf8')
  assert.ok(!/access_token|refresh_token|authorization|service_role|sb_secret_|eyJ[\w-]+\.[\w-]+\./i.test(contents))
  return contents
}
export async function verifyRecoveryExport(page){
  await page.getByText(/동기화 내역 · 2건/).click()
  const requests=JSON.parse(await download(page,'동기화 대기 기록 내보내기'))
  assert.equal(requests.length,2)
  assert.equal(new Set(requests.map(row=>row.args.p_request_id)).size,2)
}

// Inject before the page captures fetch. Service-worker requests can bypass
// Playwright routing. All auth and journal traffic still goes to local Supabase.
export function providerFixtures(){
  const original=window.fetch.bind(window)
  window.forecastFetches=0
  window.fetch=async(input,init)=>{
    const url=new URL(input.url||input,location.href)
    if(url.pathname.endsWith('/functions/v1/search-places')){
      const {provider}=JSON.parse(init.body)
      const ph=provider==='geoapify'
      return Response.json({places:[{id:provider,external:true,name:'QA '+provider,
        latitude:ph?14:36,longitude:ph?120:129,timezone:ph?'Asia/Manila':'Asia/Seoul',country_code:ph?'PH':'KR'}]})
    }
    if(!url.hostname.endsWith('.open-meteo.com'))return original(input,init)
    window.forecastFetches++
    const marine=url.hostname.startsWith('marine-api')
    const time=Array.from({length:120},(_,i)=>(Math.floor(Date.now()/3600000)+i)*3600)
    const series=value=>time.map(()=>value)
    return Response.json({latitude:14,longitude:120,timezone:'Asia/Manila',
      hourly_units:marine?{time:'unixtime',wave_height:'m',wave_period:'s'}:{time:'unixtime',wind_speed_10m:'kn'},
      hourly:marine?{time,wave_height:series(1),wave_period:series(9)}:{time,wind_speed_10m:series(6)}})
  }
}

export async function verifyAudit({page,context,app,add,mode,waitDropped,spot,sql,owner}) {
  const nav=name=>click(page.locator('.journal-nav'),name)
  const account=async name=>{await nav('마이페이지');await click(page,name)}
  const memo=page.getByRole('textbox',{name:'메모',exact:true})
  const accept=()=>page.once('dialog',dialog=>dialog.accept())
  const local=page.locator('details').filter({has:page.getByText('이 기기의 임시저장',{exact:true})})
  const cloud=page.locator('details').filter({has:page.getByText('임시저장 목록',{exact:true})})
  const drafts=()=>sql('select count(*) from journal_drafts where user_id='+owner)
  const saved=text=>sql("select count(*) from surf_sessions where notes='"+text+"' and user_id="+owner)
  const show=async list=>{if(!await list.evaluate(el=>el.open))await list.locator('summary').click()}
  await page.setViewportSize({width:390,height:844})
  assert.equal(sql("select count(*) from surf_session_conditions c join surf_sessions s on c.session_id=s.id where s.user_id="+owner+
    " and s.notes='QA draft autosaved' and (c.wave_height=0.8 or exists (select 1 from jsonb_array_elements(c.condition_intervals) q where (q->>'wave_height')::numeric=0.8))"),'1')
  await add(page,'QA expired local')
  await click(page,'임시저장')
  await page.getByText('기기에 임시저장했습니다.',{exact:true}).waitFor()
  await page.evaluate(()=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('wave-log-offline',1)
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('records','readwrite'),rows=tx.objectStore('records'),all=rows.getAll()
      tx.onabort=()=>reject(tx.error)
      all.onsuccess=()=>{
        const row=all.result.find(r=>r.kind==='draft'&&r.value?.form.notes==='QA expired local')
        if(!row || row.expires-row.updated!==168*3600000)return tx.abort()
        rows.put({...row,expires:Date.now()-1})
      }
      tx.oncomplete=()=>{db.close();resolve()}
    }
  }))
  await click(page,'임시저장')
  await page.getByText(/기기에 임시저장하지 못했습니다/).waitFor()
  await nav('캘린더')
  await show(local)
  await local.getByText('열 수 있는 기기 임시저장이 없습니다.').waitFor()
  console.log('Manual wave height reached PostgreSQL. Expired seven-day local draft could not be revived.')
  await add(page,'QA interrupted write')
  await click(page,'임시저장')
  await page.getByText('기기에 임시저장했습니다.',{exact:true}).waitFor()
  await page.evaluate(()=>{
    const add=IDBObjectStore.prototype.add
    IDBObjectStore.prototype.add=function(row,...rest){
      const result=add.call(this,row,...rest)
      if(row.kind==='queue'){IDBObjectStore.prototype.add=add;this.transaction.abort()}
      return result
    }
  })
  await click(page,'저장')
  await page.getByText(/기기에 저장하지 못해 요청/).waitFor()
  assert.equal(saved('QA interrupted write'),'0')
  const tab=await context.newPage()
  tab.setDefaultTimeout(10000)
  await tab.goto(app)
  await tab.getByText('이 기기의 임시저장',{exact:true}).click()
  await tab.getByText('기기 초안 삭제').waitFor()
  tab.once('dialog',dialog=>dialog.accept())
  await click(tab,'기기 초안 삭제')
  await tab.getByText('열 수 있는 기기 임시저장이 없습니다.').waitFor()
  await click(page,'임시저장')
  await page.getByText(/기기에 임시저장하지 못했습니다/).waitFor()
  await click(page,'저장')
  await page.getByText(/기기에 저장하지 못해 요청/).waitFor()
  await tab.close()
  await nav('캘린더')
  console.log('Aborted queue transaction retained the draft. Another tab deleted it; a stale save and submit both failed.')

  await add(page,'QA lost draft')
  await mode('lost-draft')
  await click(page,'클라우드에 임시저장')
  await waitDropped('lost-draft')
  await mode('blocked')
  assert.equal(drafts(),'1')
  await page.reload()
  await page.getByText(/동기화 내역 · 1건/).waitFor()
  await mode('online')
  await page.getByText(/동기화 내역 · 1건/).click()
  await click(page,'다시 동기화')
  await page.getByText(/저장 완료/).waitFor({timeout:30000})
  assert.equal(drafts(),'1')
  await show(cloud)
  await cloud.getByRole('button',{name:new RegExp(spot+' ·')}).click()
  assert.equal(await memo.inputValue(),'QA lost draft')
  await memo.fill('QA cloud revision')
  await page.getByRole('combobox',{name:'서핑보드',exact:true}).fill('QA board')
  await click(page,'클라우드에 임시저장')
  await page.getByText('임시저장했습니다.',{exact:true}).waitFor()
  await click(page,'취소')
  await show(cloud)
  await cloud.getByRole('button',{name:new RegExp(spot+' ·')}).click()
  assert.equal(await memo.inputValue(),'QA cloud revision')
  await click(page,'저장')
  await page.getByRole('heading',{name:'서핑 기록'}).waitFor()
  await click(page,'목록')
  await page.locator('.session-list').getByText('QA board').waitFor()
  assert.equal(drafts(),'0')
  assert.equal(saved('QA cloud revision'),'1')
  const filters=page.locator('.journal-list-filters select')
  await filters.nth(0).selectOption({index:1})
  await filters.nth(1).selectOption({label:'QA board'})
  assert.equal(await page.locator('.session-list li').count(),1)
  await page.locator('.session-list button').click()
  await click(page,'수정')
  await memo.fill('QA changed')
  await click(page,'저장')
  await page.locator('.journal-detail').getByText('QA changed').waitFor()
  assert.equal(saved('QA changed'),'1')
  accept()
  await click(page.locator('.journal-detail'),'삭제')
  await page.getByRole('heading',{name:'서핑 기록'}).waitFor()
  assert.equal(saved('QA changed'),'0')
  await add(page,'QA remove cloud')
  await click(page,'클라우드에 임시저장')
  await page.getByRole('heading',{name:'서핑 기록'}).waitFor()
  await show(cloud)
  await cloud.getByRole('button',{name:/임시저장 삭제/}).waitFor()
  accept()
  await cloud.getByRole('button',{name:/임시저장 삭제/}).click()
  await cloud.getByText('열 수 있는 임시저장이 없습니다.').waitFor()
  assert.equal(drafts(),'0')
  console.log('Lost cloud insert replay reconciled after reload. Cloud update/finalize/delete, list filters, session edit/delete verified.')

  await account('나의 서핑 노트')
  for(const [title,create,complete,reopen] of [['달성 목표','목표 추가','달성 완료','다시 진행'],['연습 포인트','메모 추가','연습 완료','다시 연습']]) {
    const group=page.getByRole('region',{name:title})
    await click(group,create)
    await group.getByLabel('새 '+title).fill('QA note')
    await click(group,'저장')
    const menu=button(group,'노트 더보기')
    await menu.click()
    await group.getByRole('heading').click()
    assert.equal(await group.getByRole('menu').count(),0)
    await menu.press('ArrowDown')
    await group.getByRole('menuitem',{name:'수정'}).press('Enter')
    await group.getByLabel('내용 수정').fill('QA edited')
    await click(group,'수정 저장')
    await group.getByText('QA edited',{exact:true}).waitFor()
    await click(group,complete)
    await group.getByRole('checkbox').check()
    await click(group,reopen)
    await button(group,complete).waitFor()
    await menu.click()
    await page.evaluate(()=>document.addEventListener('mousedown',()=>document.activeElement.blur(),{capture:true,once:true}))
    accept()
    await group.getByRole('menuitem',{name:'삭제'}).click()
    await menu.waitFor({state:'hidden'})
  }
  assert.equal(sql('select count(*) from surf_notes where user_id='+owner),'0')
  console.log('Both note categories: outside press, keyboard, edit, completion, reopen, blur before delete click.')
  await account('내 장비 관리')
  await page.getByLabel('서핑보드 이름').fill('QA test board')
  await button(page,'추가').first().click()
  const item=page.locator('li').filter({hasText:'QA test board'})
  await click(item,'이름 변경')
  await page.getByLabel('새 장비 이름').fill('QA renamed')
  await click(page,'저장')
  accept()
  await click(page.locator('li').filter({hasText:'QA renamed'}),'목록에서 제외')
  await page.getByText('QA renamed',{exact:true}).waitFor({state:'hidden'})
  await account('내 서핑 통계')
  await page.getByRole('heading',{name:'서핑 통계'}).waitFor()
  await account('환경설정')
  await page.getByText('m/s (초속)',{exact:true}).click()
  await page.locator('input[value="m/s"]:checked:enabled').waitFor({state:'attached'})
  const data=await download(page,'JSON 내보내기')
  assert.ok(data.includes('QA draft autosaved')&&!data.includes('QA changed'))
  await nav('캘린더')
  console.log('Equipment, statistics navigation, unit preference and token-free journal export checked.')
  await nav('파도 예보')
  const input=page.getByRole('combobox',{name:'서핑 스팟',exact:true})
  await input.fill('QA domestic')
  await page.getByRole('option',{name:/QA kakao/}).waitFor()
  await page.getByLabel('스팟 검색 지역').selectOption('geoapify')
  await input.fill('QA international')
  await page.getByRole('option',{name:/QA geoapify/}).click()
  await page.getByText(/마지막 예보 업데이트/).waitFor()
  await page.locator('.forecast-dates button').nth(1).click()
  await page.locator('#forecast-personal-summary').click()
  await page.getByText(/전체 일지 .*분석 가능/).waitFor()
  assert.equal(await page.evaluate(()=>window.forecastFetches),2)
  await context.setOffline(true)
  await page.getByText(/현재 예보나 추천이 아닙니다/).waitFor()
  assert.equal(await page.locator('.forecast-dates').getByText('오늘').count(),0)
  assert.equal(await page.locator('#forecast-personal-summary').count(),0)
  await context.setOffline(false)
  await nav('캘린더')
  console.log('Fixture providers: domestic/international search, forecast analysis, date switch without refetch and archived forecast labels.')
}
