import {useEffect,useState} from 'react'

export function useOfflineReady() {
  const [ready,setReady]=useState(false)
  useEffect(()=>{
    if(!import.meta.env.PROD || !('serviceWorker' in navigator))return
    let live=true,port
    const base=import.meta.env.BASE_URL
    function check(worker) {
      if(!worker || new URL(worker.scriptURL).pathname!==base+'sw.js')return
      port?.close()
      const channel=new MessageChannel()
      port=channel.port1
      port.onmessage=event=>{if(live)setReady(event.data?.ready===true)}
      worker.postMessage({type:'wave-log-check-assets'},[channel.port2])
    }
    const update=()=>check(navigator.serviceWorker.controller)
    navigator.serviceWorker.addEventListener('controllerchange',update)
    update()
    navigator.serviceWorker.register(base+'sw.js',{scope:base,updateViaCache:'none'})
      .then(()=>navigator.serviceWorker.ready).then(registration=>{
        if(live)check(registration.active)
      }).catch(()=>{})
    return()=>{live=false;port?.close();navigator.serviceWorker.removeEventListener('controllerchange',update)}
  },[])
  return ready
}
