import {useEffect,useId,useRef,useState} from 'react'
import {forecastClock} from './time.js'

const left=40,right=34,top=16
const exactHeight=value=>String(value)+' m'
export function trendGeometry(rows,width) {
  const height=Math.round(Math.min(260,Math.max(152,width*.225))),bottom=height-32
  const valid=rows.filter(row=>Number.isFinite(Date.parse(row.sampled_at)))
  const start=Date.parse(valid[0]?.sampled_at),end=Date.parse(valid.at(-1)?.sampled_at)
  const peak=Math.max(.1,...valid.map(row=>Number.isFinite(row.wave_height)&&row.wave_height>=0?row.wave_height:0))
  const power=10**Math.floor(Math.log10(peak/4))
  const step=[1,2,2.5,5,10].map(n=>n*power).find(n=>n>=peak/4)
  const max=Math.ceil(peak/step)*step
  const ticks=Array.from({length:Math.round(max/step)+1},(_,i)=>Number((i*step).toPrecision(8)))
  const y=value=>bottom-(bottom-top)*value/max
  const points=valid.map(row=>{
    const t=Date.parse(row.sampled_at)
    const x=start===end?(left+width-right)/2:left+(width-left-right)*(t-start)/(end-start)
    return {row,t,x,y:Number.isFinite(row.wave_height)&&row.wave_height>=0?y(row.wave_height):null}
  })
  const labels=[]
  for(const p of points) {
    const last=points.at(-1)
    if((!labels.length || p.x-labels.at(-1).x>=54) && (p===last || last.x-p.x>=54))labels.push(p)
  }
  return {height,bottom,points,labels,ticks:ticks.map(value=>({value,y:y(value)}))}
}
export function WaveTrend({rows,date,timezone,selected,onSelect}) {
  const plot=useRef(null),caption=useId(),[width,setWidth]=useState(420),[hover,setHover]=useState(null)
  useEffect(()=>{
    const node=plot.current
    if(!node || typeof ResizeObserver==='undefined')return
    const observer=new ResizeObserver(([entry])=>setWidth(Math.max(200,Math.round(entry.contentRect.width))))
    observer.observe(node);return()=>observer.disconnect()
  },[rows.some(row=>Number.isFinite(row.wave_height))])
  const {height,bottom,points,labels,ticks}=trendGeometry(rows,width)
  const available=points.filter(p=>p.y!=null)
  const focused=available.find(p=>p.row.sampled_at===(hover||selected)) || available.find(p=>p.row.sampled_at===selected)
  const tickLabel=p=>{
    const same=points.filter(other=>other.row.time===p.row.time)
    return same.length>1?p.row.time+' ('+(same.indexOf(p)+1)+')':p.row.time
  }
  return <figure className="forecast-trend" aria-labelledby={caption}>
    <figcaption id={caption}>해상 유의파고 추이 <small>(m)</small>{date && <small className="forecast-chart-date">{date}{timezone?' · '+timezone:''}</small>}</figcaption>
    {!available.length?<p className="empty">선택한 날짜에 표시할 파고 값이 없습니다.</p>:<>
      <div className="forecast-plot" ref={plot} onPointerLeave={()=>setHover(null)}>
        <svg width={width} height={height} viewBox={'0 0 '+width+' '+height} role="img" aria-label="현지 시간별 해상 모델 유의파고, 미터">
          {ticks.map(tick=><g key={tick.value}><path className="forecast-axis" d={'M '+left+' '+tick.y+' H '+(width-right)}/><text x={left-6} y={tick.y+4} textAnchor="end">{tick.value}</text></g>)}
          {labels.map(p=><text key={p.t} x={p.x} y={bottom+19} textAnchor="middle">{tickLabel(p)}</text>)}
          <g className="forecast-wave-line">{points.map((p,i)=>{
            const previous=points[i-1]
            return previous?.y!=null && p.y!=null && p.t-previous.t<=3*3600000?<line key={p.t} x1={previous.x} y1={previous.y} x2={p.x} y2={p.y}/>:null
          })}</g>
          {available.map(p=><circle key={p.t} className="forecast-wave-point" cx={p.x} cy={p.y} r={p===focused?5:3}/>)}
        </svg>
        {available.map(p=><button key={p.t} type="button" className="forecast-point-button" style={{left:p.x/width*100+'%',top:p.y/height*100+'%'}}
          aria-label={forecastClock(p.row,rows)+' · '+exactHeight(p.row.wave_height)} aria-pressed={p.row.sampled_at===selected}
          onPointerEnter={e=>{if(e.pointerType==='mouse')setHover(p.row.sampled_at)}} onFocus={()=>setHover(p.row.sampled_at)} onBlur={()=>setHover(null)}
          onClick={()=>{setHover(null);onSelect?.(p.row.sampled_at)}}/>)}
      </div>
      <output className="forecast-chart-value">{focused?<><time dateTime={focused.row.sampled_at}>{forecastClock(focused.row,rows)}</time> · <strong>{exactHeight(focused.row.wave_height)}</strong></>:selected?'선택한 시각의 파고 값이 없습니다.':'예보 지점을 선택하세요.'}</output>
    </>}
  </figure>
}
