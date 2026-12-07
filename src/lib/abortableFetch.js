// Keep both cancellation sources active until the entire operation, including JSON, finishes.
export async function withAbortSignal(ownerSignal,requestSignal,run) {
  const controller=new AbortController(),signals=[ownerSignal,requestSignal].filter(Boolean)
  const abort=()=>controller.abort()
  try {
    for(const signal of signals){signal.throwIfAborted();signal.addEventListener('abort',abort,{once:true})}
    return await run(controller.signal)
  } finally {for(const signal of signals)signal.removeEventListener('abort',abort)}
}
