import { useSyncExternalStore } from 'react'
import { savedFields } from './savedConditions'
import { conditionFields } from './conditionModel'

const query='(max-width: 600px)'
function subscribe(listener) {
  const media=window.matchMedia(query)
  media.addEventListener('change',listener)
  return ()=>media.removeEventListener('change',listener)
}
const snapshot=()=>window.matchMedia(query).matches
export function useCompactConditions() {
  return useSyncExternalStore(subscribe,snapshot,()=>false)
}
export const conditionLabel=key=>key==='swell_direction' ? '스웰 방향' : conditionFields[key].label

export default function ConditionCards({rows,renderValue,labelFor=conditionLabel}) {
  return <div className="condition-cards">{rows.map(row=><section className="condition-sample" key={row.id}>
    <h4>{row.label}</h4>
    <dl>{savedFields.map(key=><div className="condition-sample-field" key={key}><dt>{labelFor(key)}</dt><dd>{renderValue(row,key)}</dd></div>)}</dl>
  </section>)}</div>
}
