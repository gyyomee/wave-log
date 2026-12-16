// Run against the isolated offline-qa proxy, never against production.
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {setTimeout as sleep} from 'node:timers/promises'
import {providerFixtures,verifyAudit,verifyRecoveryExport} from './verifyAudit.mjs'
import {verifyIntegrity} from './verifyIntegrity.mjs'

const {chromium,webkit}=await import(pathToFileURL(process.env.PLAYWRIGHT_MODULE).href)
const engine=process.env.OFFLINE_QA_ENGINE==='webkit'?webkit:chromium
const base='http://127.0.0.1:5192',app=base+'/wave-log/'
const profile=mkdtempSync(join(tmpdir(),'wave-log-browser-'))
const email='wave-log-offline-browser-'+randomUUID()+'@example.test'
const password='Test-'+randomUUID(),spot='Offline QA Manila',otherEmail='wave-log-offline-browser-'+randomUUID()+'@example.test'
const sql=query=>execFileSync('docker',['exec','supabase_db_wave-log','psql','-X','-U','postgres','-d','postgres','-At','-v','ON_ERROR_STOP=1','-c',query],{encoding:'utf8'}).trim()
const mode=async value=>assert.equal((await fetch(base+'/__qa_network',{method:'POST',body:value})).status,204)
async function waitDropped(expected){
  for(let i=0;i<120;i++){
    const state=await (await fetch(base+'/__qa_network')).json()
    if(state.mode===expected&&state.lost)return
    await sleep(250)
  }
  throw new Error('Expected dropped committed response: '+expected)
}
async function launch(){
  const browser=await engine.launchPersistentContext(profile,{headless:true,...(engine===chromium&&process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{})})
  await browser.addInitScript(providerFixtures)
  return browser
}
let context

async function add(page,note,{submit=false,field=false}={}) {
  await page.getByRole('button',{name:'기록 추가',exact:true}).first().click()
  await page.getByRole('combobox',{name:'서핑 스팟',exact:true}).fill(spot)
  await page.getByRole('option',{name:new RegExp(spot)}).click()
  await page.getByText(/Asia\/Manila 현지 시각/).waitFor()
  await page.getByRole('textbox',{name:'메모',exact:true}).fill(note)
  if(field)await page.getByRole('spinbutton',{name:/^파고 /}).first().fill('0.8')
  if(submit)await page.getByRole('button',{name:'저장',exact:true}).click()
}
try {
  await mode('online')
  context=await launch()
  let page=context.pages()[0]||await context.newPage()
  page.setDefaultTimeout(12000)
  await page.goto(app)
  await page.getByText('로컬 검증 제어',{exact:true}).click()
  await page.getByLabel('테스트 이메일').fill(email)
  await page.getByLabel('테스트 비밀번호').fill(password)
  await page.getByRole('button',{name:'로컬 계정 만들기'}).click()
  await page.getByText(/오프라인 사용 준비 완료/).waitFor().catch(async error=>{
    console.error(await page.evaluate(async()=>{
      if(!navigator.serviceWorker)return 'Service Worker API not available'
      let registration
      try {registration=await navigator.serviceWorker.register('/wave-log/sw.js')}
      catch(error){return error.message}
      return {active:registration.active?.state,waiting:registration.waiting?.state,installing:registration.installing?.state,
        control:navigator.serviceWorker.controller?.state,caches:await caches.keys()}
    }))
    throw error
  })
  assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller?.state),'activated')
  sql("insert into public.surf_spots(user_id,name,country,country_code,timezone) select id,'"+spot+"','PH','PH','Asia/Manila' from auth.users where email='"+email+"';")
  await page.reload()
  await page.waitForResponse(response=>response.url().includes('/surf_sessions')&&response.ok())
  console.log('Authenticated local account, active shell cache, saved Manila test spot.')

  if(process.env.INTEGRITY_ONLY){
    await verifyIntegrity({page,context,app,add,mode,waitDropped,spot,sql,launch,replaceContext(next){context=next},
      owner:"(select id from auth.users where email='"+email+"')",baseline:process.env.INTEGRITY_ONLY==='baseline',
      legacy:process.env.INTEGRITY_ONLY==='legacy'})
  } else {
  await mode('offline')
  await context.setOffline(true)
  await page.reload()
  await page.setViewportSize({width:390,height:844})
  await page.getByRole('heading',{name:'서핑 기록'}).waitFor()
  await page.getByText(/오프라인/).first().waitFor()
  await add(page,'QA draft autosaved',{field:true})
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  await page.waitForTimeout(900) // Advance past the real input debounce, without clicking Save.
  await context.close()
  context=await launch()
  await context.setOffline(true)
  page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(12000)
  await page.goto(app)
  await page.getByText('이 기기의 임시저장',{exact:true}).click()
  await page.getByRole('button',{name:new RegExp(spot+' ·')}).click()
  assert.equal(await page.getByRole('textbox',{name:'메모',exact:true}).inputValue(),'QA draft autosaved')
  assert.equal(await page.getByRole('spinbutton',{name:/^파고 /}).first().inputValue(),'0.8')
  await page.getByRole('button',{name:'저장',exact:true}).click()
  await page.getByText(/동기화 대기 · 1건/).first().waitFor()
  await add(page,'QA second pending',{submit:true})
  await page.getByText(/동기화 대기 · 2건/).first().waitFor()
  await verifyRecoveryExport(page)
  const pending=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const open=indexedDB.open('wave-log-offline',1)
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>{
      const db=open.result,tx=db.transaction('records','readwrite'),store=tx.objectStore('records'),request=store.getAll()
      tx.onabort=()=>reject(tx.error)
      request.onsuccess=()=>{
        const rows=request.result.filter(row=>row.kind==='queue')
        for(const row of rows)store.put({...row,updated:row.updated-8*86400000})
        tx.oncomplete=()=>{db.close();resolve(rows.map(row=>row.request.args.p_request_id))}
      }
      request.onerror=()=>reject(request.error)
    }
  }))
  assert.equal(new Set(pending).size,2)
  await page.reload()
  await page.getByText(/동기화 대기 · 2건/).first().waitFor()
  assert.equal(sql("select count(*) from surf_sessions where notes in ('QA draft autosaved','QA second pending') and user_id=(select id from auth.users where email='"+email+"');"),'0')
  console.log('Offline reload and full browser reopen; autosaved text and wave height restored; two pending requests survived an eight-day age.')

  await mode('blocked')
  await context.setOffline(false)
  const updated=await (await fetch(base+'/__qa_worker',{method:'POST'})).text()
  await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()})
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.getRegistration())?.waiting)
  await context.close()
  context=await launch()
  page=context.pages()[0]||await context.newPage();page.setDefaultTimeout(12000)
  await page.goto(app)
  await page.waitForFunction(async suffix=>(await caches.keys()).filter(name=>name.startsWith('wave-log-shell-')).every(name=>name.endsWith(suffix))&&(await caches.keys()).some(name=>name.endsWith(suffix)),'-qa'+updated)
  await page.getByText(/동기화 대기 · 2건/).first().waitFor()
  console.log('A real service-worker cache version replacement preserved both queued submissions.')
  await context.setOffline(true)
  const sibling=await context.newPage()
  await sibling.goto(app)
  await sibling.getByText(/동기화 대기 · 2건/).first().waitFor()
  await mode('lost')
  await page.getByText(/동기화 내역 ·/).click()
  await context.setOffline(false)
  await waitDropped('lost')
  const retry=page.getByRole('button',{name:'다시 동기화'})
  if(await retry.isVisible())await retry.click()
  await page.getByText('저장 완료',{exact:false}).first().waitFor({timeout:20000})
  await page.waitForFunction(()=>!document.querySelector('.journal-device details'))
  assert.equal(sql("select count(*) from surf_sessions where session_timezone='Asia/Manila' and notes in ('QA draft autosaved','QA second pending') and user_id=(select id from auth.users where email='"+email+"');"),'2')
  assert.equal(sql("select count(*) from journal_mutation_receipts where request_id in ("+pending.map(id=>"'"+id+"'").join(',')+");"),'2')
  await sibling.close()
  console.log('Dropped committed response with two open tabs, original requests reconciled, two Manila sessions and exactly two receipts.')

  await mode('slow')
  const network=engine===chromium?await context.newCDPSession(page):null
  if(network){
    await network.send('Network.enable')
    await network.send('Network.emulateNetworkConditions',{offline:false,latency:250,downloadThroughput:100000,uploadThroughput:50000})
  }
  await add(page,'QA slow connection',{submit:true})
  await page.getByText(/기기에 저장되었습니다/).first().waitFor()
  await page.waitForFunction(()=>!document.querySelector('.journal-device details'),{},{timeout:25000})
  assert.equal(sql("select count(*) from surf_sessions where notes='QA slow connection' and user_id=(select id from auth.users where email='"+email+"');"),'1')
  console.log('Delayed server responses did not block the local save; persisted once after synchronization.')
  if(network)await network.detach()

  await mode('online')
  await verifyAudit({page,context,app,add,mode,waitDropped,spot,sql,owner:"(select id from auth.users where email='"+email+"')"})

  await mode('blocked')
  await add(page,'QA account isolation',{submit:true})
  await page.getByText(/동기화 대기 · 1건/).first().waitFor()
  await page.getByRole('button',{name:'마이페이지',exact:true}).click()
  const confirm=page.waitForEvent('dialog')
  const logout=page.getByRole('button',{name:'로그아웃',exact:true}).click()
  const dialog=await confirm
  assert.match(dialog.message(),/동기화되지 않은 기록/)
  await dialog.accept();await logout
  await page.getByRole('button',{name:'카카오로 시작하기'}).waitFor()
  await page.getByText('로컬 검증 제어',{exact:true}).click()
  await page.getByLabel('테스트 이메일').fill(otherEmail)
  await page.getByLabel('테스트 비밀번호').fill(password)
  await page.getByRole('button',{name:'로컬 계정 만들기'}).click()
  await page.getByRole('navigation',{name:'메인 메뉴'}).getByRole('button',{name:'캘린더',exact:true}).click()
  await page.getByRole('heading',{name:'서핑 기록'}).waitFor()
  await page.getByRole('button',{name:'목록',exact:true}).click()
  await page.getByText('이 기기의 임시저장',{exact:true}).click()
  await page.getByText('열 수 있는 기기 임시저장이 없습니다.').waitFor()
  await page.getByText('아직 서핑 기록이 없습니다.').waitFor()
  assert.equal(await page.getByText(/Offline QA Manila/).count(),0)
  assert.equal(await page.getByText('동기화 대기 기록 내보내기').count(),0)
  assert.equal(await page.getByText('다시 동기화').count(),0)
  assert.equal(await page.getByText(/동기화 내역 ·/).count(),0)
  assert.equal(sql("select count(*) from surf_sessions where notes='QA account isolation' and user_id in (select id from auth.users where email in ('"+email+"','"+otherEmail+"'));"),'0')
  await mode('online')
  await page.getByLabel('테스트 이메일').fill(email)
  await page.getByLabel('테스트 비밀번호').fill(password)
  await page.getByRole('button',{name:'로컬 계정 로그인'}).click()
  const resumed=page.getByText(/동기화 내역 · 1건/),savedStatus=page.getByText(/저장 완료/)
  await resumed.or(savedStatus).first().waitFor({timeout:15000})
  if(await resumed.isVisible()){
    await resumed.click()
    const retry=page.getByRole('button',{name:'다시 동기화'})
    if(await retry.isVisible()&&await retry.isEnabled())await retry.click()
  }
  await savedStatus.waitFor({timeout:45000}).catch(async error=>{
    console.error(await page.locator('.journal-device').allTextContents())
    throw error
  })
  assert.equal(sql("select count(*) from surf_sessions where notes='QA account isolation' and user_id=(select id from auth.users where email='"+email+"');"),'1')
  console.log('Logout warned and preserved pending data; another account could not see or publish it; original account recovered it.')

  await mode('offline')
  await context.setOffline(true)
  assert.equal(await page.evaluate(()=>{
    const key=Object.keys(localStorage).find(key=>key.startsWith('sb-')&&key.endsWith('-auth-token'))
    if(!key)return false
    const session=JSON.parse(localStorage.getItem(key))
    session.expires_at=1
    localStorage.setItem(key,JSON.stringify(session))
    return true
  }),true)
  await page.reload()
  await page.getByRole('heading',{name:'서핑 기록'}).waitFor()
  await add(page,'QA expired session offline')
  await page.getByRole('button',{name:'임시저장',exact:true}).click()
  await page.getByText('기기에 임시저장했습니다.',{exact:true}).waitFor()
  console.log('An expired SDK session did not block local draft editing while entirely offline.')

  await mode('online')
  await context.setOffline(false)
  const storageFailure=await context.newPage()
  storageFailure.setDefaultTimeout(15000)
  await storageFailure.addInitScript(()=>{
    Object.defineProperty(IDBFactory.prototype,'open',{configurable:true,value(){
      throw new DOMException('QA storage blocked','QuotaExceededError')
    }})
  })
  await storageFailure.goto(app)
  assert.equal(await storageFailure.evaluate(()=>{
    try {indexedDB.open('wave-log-qa-check');return false}
    catch(error){return error.name==='QuotaExceededError'}
  }),true)
  await storageFailure.getByRole('button',{name:'카카오로 시작하기'}).or(
    storageFailure.getByRole('button',{name:'기록 추가',exact:true}).first()).first().waitFor()
  if(await storageFailure.getByRole('button',{name:'카카오로 시작하기'}).isVisible()){
    await storageFailure.getByText('로컬 검증 제어',{exact:true}).click()
    await storageFailure.getByLabel('테스트 이메일').fill(email)
    await storageFailure.getByLabel('테스트 비밀번호').fill(password)
    await storageFailure.getByRole('button',{name:'로컬 계정 로그인'}).click()
  }
  await add(storageFailure,'QA storage failure',{submit:true})
  await storageFailure.getByRole('alert').filter({hasText:'기기에 저장하지 못해 요청을 보내지 않았습니다.'}).waitFor()
  assert.equal(sql("select count(*) from surf_sessions where notes='QA storage failure' and user_id=(select id from auth.users where email='"+email+"');"),'0')
  console.log('Storage failure showed an explicit error and did not send an unprotected submission.')
  }
} finally {
  if(context)await context.close()
  await mode('online').catch(()=>{})
  sql("delete from auth.users where email in ('"+email+"','"+otherEmail+"');")
  rmSync(profile,{recursive:true,force:true})
}
