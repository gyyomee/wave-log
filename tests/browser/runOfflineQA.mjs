import {execFileSync,spawn,spawnSync} from 'node:child_process'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const report=execFileSync('npx',['--no-install','supabase','status','--output','json'],{encoding:'utf8',stdio:['ignore','pipe','ignore']})
const local=JSON.parse(report.slice(report.indexOf('{')))
if(!/^http:\/\/(127\.0\.0\.1|localhost):54321\/?$/.test(local.API_URL))throw new Error('Local Supabase required')
const key=local.PUBLISHABLE_KEY||local.ANON_KEY
if(!key)throw new Error('Local publishable key required')
const dist=mkdtempSync(join(tmpdir(),'wave-log-offline-qa-'))
try {
  const result=spawnSync('npm',['run','build','--','--mode','offline-qa','--outDir',dist],{
    stdio:'inherit',env:{...process.env,VITE_SUPABASE_URL:'http://127.0.0.1:5192/backend',VITE_SUPABASE_PUBLISHABLE_KEY:key},
  })
  if(result.status!==0)throw new Error('QA build failed')
  const proxy=spawn(process.execPath,['tests/browser/offlineProxy.mjs',dist],{stdio:'inherit'})
  process.once('SIGINT',()=>proxy.kill())
  process.once('SIGTERM',()=>proxy.kill())
  process.exitCode=await new Promise((resolve,reject)=>{
    proxy.once('exit',code=>resolve(code??0));proxy.once('error',reject)
  })
}finally{rmSync(dist,{recursive:true,force:true})}
