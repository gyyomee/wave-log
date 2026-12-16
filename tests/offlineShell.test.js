import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {runInNewContext} from 'node:vm'

const script=readFileSync(new URL('../src/offline/worker.js',import.meta.url),'utf8')

test('worker precaches only its shell, bypasses auth and private APIs, and retires old static caches',async()=>{
  const scope='https://test.example/wave-log/'
  const handlers={},added=[],deleted=[]
  const assetPaths=['index.html','assets/app.js','manifest.webmanifest']
  const cache={
    addAll:async requests=>added.push(...requests.map(r=>r.url)),
    match:async value=>added.includes(value?.url||value)?'shell response':undefined,
  }
  runInNewContext(script.replace('__SHELL_VERSION__','new').replace('__SHELL_FILES__',JSON.stringify(assetPaths)),{
    URL,Request,
    self:{registration:{scope},clients:{claim:async()=>{}},addEventListener:(name,callback)=>{handlers[name]=callback}},
    caches:{open:async()=>cache,keys:async()=>['wave-log-shell-old','wave-log-shell-new','other-app'],delete:async key=>deleted.push(key)},
    fetch:()=>{throw new Error('Network offline')},
  })
  const lifecycle=type=>new Promise(resolve=>handlers[type]({waitUntil:resolve}))
  await lifecycle('install')
  assert.deepEqual(added,assetPaths.map(path=>scope+path))
  await lifecycle('activate')
  assert.deepEqual(deleted,['wave-log-shell-old'])
  const request=(url,mode='navigate',method='GET')=>{
    let response
    handlers.fetch({request:{url,mode,method},respondWith:value=>{response=value}})
    return response
  }
  assert.equal(await request(scope),'shell response')
  assert.equal(await request(scope+'assets/app.js','same-origin'),'shell response')
  for(const candidate of [scope+'?code=test',scope+'rest/v1/surf_sessions',scope+'auth/v1/callback','https://api.example/rest/v1/journal_drafts'])
    assert.equal(request(candidate),undefined)
  assert.equal(request(scope+'assets/app.js','same-origin','POST'),undefined)
})
