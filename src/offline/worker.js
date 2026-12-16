const cacheName='wave-log-shell-__SHELL_VERSION__'
const shellFiles=__SHELL_FILES__
const scope=new URL(self.registration.scope)
const assets=new Set(shellFiles.map(path=>new URL(path,scope).href))
const index=new URL('index.html',scope).href

self.addEventListener('install',event=>{
  const requests=[...assets].map(url=>new Request(url,{cache:'reload'}))
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(requests)))
  // Do not replace an active tab's asset version while it still has lazy imports.
})
self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    for(const key of await caches.keys())
      if(key.startsWith('wave-log-shell-') && key!==cacheName)await caches.delete(key)
    await self.clients.claim()
  })())
})
self.addEventListener('message',event=>{
  if(event.data?.type!=='wave-log-check-assets'||!event.ports[0])return
  event.waitUntil((async()=>{
    const cache=await caches.open(cacheName)
    const ready=(await Promise.all([...assets].map(url=>cache.match(url)))).every(Boolean)
    event.ports[0].postMessage({ready})
  })().catch(()=>event.ports[0].postMessage({ready:false})))
})
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url)
  if(req.method!=='GET'||url.origin!==scope.origin)return
  if(req.mode==='navigate'){
    if(url.search || ![scope.pathname,new URL('index.html',scope).pathname].includes(url.pathname))return
    event.respondWith(caches.open(cacheName).then(cache=>cache.match(index)).then(hit=>hit||fetch(req)))
  }else if(assets.has(url.href)){
    event.respondWith(caches.open(cacheName).then(cache=>cache.match(req)).then(hit=>hit||fetch(req)))
  }
})
