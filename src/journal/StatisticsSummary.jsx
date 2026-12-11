import {useCompactConditions} from './ConditionCards'

const format=value=>value==null ? '-' : new Intl.NumberFormat('ko-KR',{maximumFractionDigits:2}).format(value)
export const statisticMetrics=[
  {key:'count',label:'기록 수',value:row=>String(row.count)},
  {key:'hours',label:'시간',value:row=>format(row.hours)+'h'},
  {key:'overall',label:'평균 만족도',value:row=>format(row.overall)},
  {key:'wave',label:'평균 파도 평점',value:row=>format(row.wave)},
]
export function StatisticsCards({rows}) {
  return <ul className="statistics-cards">{rows.map(row=><li key={row.id}><h4>{row.label}</h4><dl>{statisticMetrics.map(metric=><div key={metric.key}><dt>{metric.label}</dt><dd>{metric.value(row)}</dd></div>)}</dl></li>)}</ul>
}
export function StatisticsTable({title,rows}) {
  return <div className="saved-wave-scroll" tabIndex={0} role="region" aria-label={title}><table className="saved-wave-table statistics-table"><thead><tr><th scope="col">{title}</th>{statisticMetrics.map(metric=><th scope="col" key={metric.key}>{metric.label}</th>)}</tr></thead><tbody>{rows.map(row=><tr key={row.id}><th scope="row">{row.label}</th>{statisticMetrics.map(metric=><td key={metric.key}>{metric.value(row)}</td>)}</tr>)}</tbody></table></div>
}
export default function StatisticsSummary({title,rows}) {
  const compact=useCompactConditions()
  return <section className="statistics-section"><h3>{title}</h3>{compact?<StatisticsCards rows={rows}/>:<StatisticsTable title={title} rows={rows}/>}</section>
}
