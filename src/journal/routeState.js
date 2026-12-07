export function recordRouteState(page,loading,error,selected) {
  if(!['edit','detail'].includes(page))return null
  if(loading)return 'loading'
  if(error)return 'error'
  return selected ? 'ready' : 'missing'
}
