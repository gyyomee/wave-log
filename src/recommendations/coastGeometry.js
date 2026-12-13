import {directionSeparation} from './spotEnvironment.js'

const degrees=Math.PI/180, metres=6371008.8*degrees
const wrap=angle=>((angle+180)%360+360)%360-180
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const bearing=(east,north)=>(Math.atan2(east,north)/degrees+360)%360
const cross=(ax,ay,bx,by)=>ax*by-ay*bx
const mix=(a,b,t)=>[a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1])]
export const coastRules=Object.freeze({
  scales:Object.freeze([120,320,900]), maxInland:180,maxOffshore:400,nearCompetitor:300,
  maxNearSegment:180,maxAngleSpread:22,minStraightness:.88,maxBend:47,rayLimit:450,
  scoring:Object.freeze({maxInland:75,maxOffshore:170,maxAngleSpread:10,minStraightness:.96,
    maxBend:26,maxNearSegment:120,rayLimit:1000}),
})
const method='metric-directed-chords-v1'

function valid(point){
  return Array.isArray(point)&&point.length===2&&point.every(Number.isFinite)&&Math.abs(point[0])<=180&&Math.abs(point[1])<=90
}
function localProjection([lon,lat]){
  const cos=Math.cos(lat*degrees)
  return ([x,y])=>[wrap(x-lon)*metres*cos,(y-lat)*metres]
}
function segments(geometry,project){
  const points=new Map(),edges=new Map()
  function node(raw){
    if(!valid(raw))return null
    const key=wrap(raw[0]).toFixed(6)+','+raw[1].toFixed(6)
    if(!points.has(key))points.set(key,{key,point:project(raw),incoming:[],outgoing:[]})
    return points.get(key)
  }
  for(const part of geometry){
    if(![1,-1,0].includes(part?.waterRight)||!Array.isArray(part.points))continue
    for(let i=1;i<part.points.length;i++){
      let a=node(part.points[i-1]),b=node(part.points[i])
      if(!a||!b||a===b||Math.abs(a.point[0]-b.point[0])>1000000)continue
      if(part.waterRight===-1)[a,b]=[b,a]
      const length=distance(a.point,b.point)
      if(length<.05)continue
      const key=[a.key,b.key].sort().join('/')
      const prior=edges.get(key)
      const known=part.waterRight!==0
      if(prior){if(!known||a!==prior.a)prior.known=false;continue}
      edges.set(key,{key,a,b,length,known})
    }
  }
  for(const edge of edges.values()){
    edge.a.outgoing.push(edge);edge.b.incoming.push(edge)
  }
  return [...edges.values()]
}
function nearestOn(edge){
  const a=edge.a.point,b=edge.b.point
  const dx=b[0]-a[0],dy=b[1]-a[1],length=edge.length
  const t=Math.max(0,Math.min(1,-(a[0]*dx+a[1]*dy)/(length*length)))
  const point=mix(a,b,t)
  return {edge,t,point,distance:Math.hypot(...point),seaSide:cross(dx,dy,-point[0],-point[1])<=0}
}
function walk(edge,t,forward,scales){
  const samples=[],used=new Set([edge.key])
  let traversed=0,current=edge,startT=t,scaleIndex=0
  while(current && scaleIndex<scales.length){
    const span=current.length*(forward?1-startT:startT)
    while(scaleIndex<scales.length && scales[scaleIndex]<=traversed+span){
      const ahead=(scales[scaleIndex]-traversed)/current.length
      samples.push(mix(current.a.point,current.b.point,startT+(forward?ahead:-ahead)))
      scaleIndex++
    }
    if(scaleIndex===scales.length)break
    traversed+=span
    const node=forward?current.b:current.a
    const next=forward?node.outgoing:node.incoming
    if(node.incoming.length!==1||node.outgoing.length!==1||!next[0].known)break
    current=next[0]
    if(used.has(current.key))return {samples,used,loop:true}
    used.add(current.key);startT=forward?0:1
  }
  return {samples,used,loop:false}
}
function crossed(edges,point,angle,limit){
  const x=Math.sin(angle*degrees),y=Math.cos(angle*degrees)
  return edges.some(({a,b})=>{
    const [ax,ay]=a.point,[bx,by]=b.point,dx=bx-ax,dy=by-ay
    const determinant=cross(x,y,dx,dy)
    if(Math.abs(determinant)<1e-9)return false
    const t=cross(ax-point[0],ay-point[1],dx,dy)/determinant
    const at=cross(ax-point[0],ay-point[1],x,y)/determinant
    return t>18 && t<=limit && at>=0 && at<=1
  })
}

export function estimateCoast(location,geometry,{source,version}={}){
  const selected=[location?.longitude,location?.latitude]
  const basis={coordinates:{longitude:selected[0],latitude:selected[1]},source,version,method,scales:coastRules.scales,scoringEligible:false}
  const reject=(reason,evidence={},status='ambiguous')=>({...basis,...evidence,status,reason})
  if(!valid(selected)||Math.abs(selected[1])>=85||!Array.isArray(geometry)||!geometry.length)
    return reject('no-coverage',{},'unavailable')
  const edges=segments(geometry,localProjection(selected))
  if(!edges.length)return reject('no-geometry',{},'unavailable')
  const candidates=edges.map(nearestOn).sort((a,b)=>a.distance-b.distance||a.edge.key.localeCompare(b.edge.key))
  const best=candidates[0]
  const evidence={distance:best.distance,side:best.seaSide?'sea':'land'}
  const r=coastRules
  if(best.distance>(best.seaSide?r.maxOffshore:r.maxInland))return reject('far-from-coast',evidence,'unavailable')
  if(!best.edge.known)return reject('land-water-uncertain',evidence)
  const back=walk(best.edge,best.t,false,r.scales),front=walk(best.edge,best.t,true,r.scales)
  if(back.loop||front.loop||[...back.used].some(key=>key!==best.edge.key&&front.used.has(key)))
    return reject('compact-island-or-loop',evidence)
  const used=new Set([...front.used,...back.used])
  if(candidates.some(c=>!used.has(c.edge.key)&&c.distance<Math.min(r.nearCompetitor,best.distance+100)))
    return reject('competing-coastlines',evidence)
  if(back.samples.length!==r.scales.length||front.samples.length!==r.scales.length)
    return reject('disconnected-or-incomplete',evidence)
  if(best.edge.length>r.maxNearSegment)return reject('sparse-geometry',evidence)
  const chords=r.scales.map((scale,i)=>{
    const a=back.samples[i],b=front.samples[i]
    const from=bearing(best.point[0]-a[0],best.point[1]-a[1]),to=bearing(b[0]-best.point[0],b[1]-best.point[1])
    return {scale,normal:bearing((b[1]-a[1]),-(b[0]-a[0])),straightness:distance(a,b)/(2*scale),bend:directionSeparation(from,to)}
  })
  const spread=Math.max(...chords.flatMap(a=>chords.map(b=>directionSeparation(a.normal,b.normal))))
  const straightness=Math.min(...chords.map(a=>a.straightness)),bend=Math.max(...chords.map(a=>a.bend))
  const normal=chords[1].normal
  Object.assign(evidence,{spread,straightness,bend,chords})
  if(spread>r.maxAngleSpread||straightness<r.minStraightness||bend>r.maxBend)
    return reject('unstable-coastline',evidence)
  const intersections=limit=>[normal,normal+30,normal-30,normal+180].some(angle=>crossed(edges,best.point,angle,limit))
  if(intersections(r.rayLimit))return reject('nearby-shore-or-barrier',evidence)
  const strict=r.scoring
  const scoringEligible=best.distance<=(best.seaSide?strict.maxOffshore:strict.maxInland) &&
    best.edge.length<=strict.maxNearSegment && spread<=strict.maxAngleSpread && straightness>=strict.minStraightness &&
    bend<=strict.maxBend && !intersections(strict.rayLimit)
  return {...basis,...evidence,status:'estimated',seawardBearing:normal,scoringEligible}
}
