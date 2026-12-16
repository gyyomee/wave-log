// Loopback only; serves the QA build and forwards credentials to local Supabase only.
import {createServer} from 'node:http'
import {createReadStream,readFileSync,statSync} from 'node:fs'
import {resolve,extname,sep} from 'node:path'
import {setTimeout as sleep} from 'node:timers/promises'

const dist=resolve(process.argv[2])
let mode='online',lost=false
let workerVersion=0
const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2','.webmanifest':'application/manifest+json'}
const read=async req=>{const chunks=[];for await(const chunk of req)chunks.push(chunk);return Buffer.concat(chunks)}
createServer(async(req,res)=>{
  try {
    const url=new URL(req.url,'http://127.0.0.1:5192')
    if(url.pathname==='/__qa_network'&&req.method==='GET')return res.writeHead(200,{'Cache-Control':'no-store'}).end(JSON.stringify({mode,lost}))
    if(url.pathname==='/__qa_worker'&&req.method==='POST'){
      workerVersion++
      return res.end(String(workerVersion))
    }
    if(url.pathname==='/__qa_network'&&req.method==='POST'){
      const next=(await read(req)).toString()
      if(!['online','offline','slow','lost','lost-draft','blocked'].includes(next))return res.writeHead(400).end()
      mode=next;lost=false;return res.writeHead(204).end()
    }
    if(mode==='offline')return req.socket.destroy()
    if(url.pathname.startsWith('/backend/')){
      const body=['GET','HEAD'].includes(req.method)?undefined:await read(req)
      const headers={...req.headers};delete headers.host;delete headers.connection
      const target='http://127.0.0.1:54321'+url.pathname.slice('/backend'.length)+url.search
      const mutation=/\/rpc\/(save_surf_journal(?:_v2)?|finalize_journal_draft|create_journal_draft)$/.test(url.pathname)
      if(mode==='blocked'&&mutation)return req.socket.destroy()
      const drop=!lost&&((mode==='lost'&&mutation)||(mode==='lost-draft'&&/\/rpc\/(save_journal_draft|create_journal_draft)$/.test(url.pathname)))
      if(mode==='slow')await sleep(1800)
      const response=await fetch(target,{method:req.method,headers,body})
      const data=Buffer.from(await response.arrayBuffer())
      if(drop&&response.ok){
        lost=true
        console.log('QA: committed RPC response dropped:',url.pathname.split('/').pop())
        res.writeHead(200,{'content-type':'application/json','content-length':data.length})
        res.write(data.subarray(0,1))
        await sleep(50)
        return req.socket.destroy()
      }
      const output=Object.fromEntries(response.headers)
      delete output['content-encoding'];output['content-length']=data.length
      return res.writeHead(response.status,output).end(data)
    }
    if(!url.pathname.startsWith('/wave-log/'))return res.writeHead(404).end()
    const file=resolve(dist,decodeURIComponent(url.pathname.slice('/wave-log/'.length))||'index.html')
    if(!file.startsWith(dist+sep)||!statSync(file,{throwIfNoEntry:false})?.isFile())return res.writeHead(404).end()
    res.setHeader('Content-Type',types[extname(file)]||'application/octet-stream')
    res.setHeader('Cache-Control','no-store')
    if(url.pathname==='/wave-log/sw.js'&&workerVersion)
      return res.end(readFileSync(file,'utf8').replace(/wave-log-shell-[a-f\d]+/,'$&-qa'+workerVersion))
    createReadStream(file).pipe(res)
  }catch{if(!res.headersSent)res.writeHead(502);res.end()}
}).listen(5192,'127.0.0.1',()=>console.log('Wave Log isolated QA: http://127.0.0.1:5192/wave-log/'))
