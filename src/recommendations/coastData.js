import {estimateCoast} from './coastGeometry.js'

export const coastSource=Object.freeze({name:'OpenStreetMap contributors',url:'https://www.openstreetmap.org/copyright'})
const boundsOK=b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]>=-180&&b[2]<=180&&b[1]>=-90&&b[3]<=90&&b[0]<b[2]&&b[1]<b[3]
const filename=/^[a-z0-9-]+\.json$/
export function coveredTile(tiles,latitude,longitude){
  if(!Number.isFinite(latitude)||!Number.isFinite(longitude))return null
  return tiles.find(({bounds:[w,s,e,n]})=>s<=latitude&&latitude<=n&&
    (w<=longitude&&longitude<=e||longitude===180&&w===-180||longitude===-180&&e===180))??null
}
function readManifest(data){
  if(data?.schema!==1||data.crs!=='EPSG:4326'||data.license!=='ODbL-1.0'||typeof data.version!=='string'||
    !Array.isArray(data.tiles)||data.tiles.some(tile=>!boundsOK(tile?.bounds)||!filename.test(tile?.file)||typeof tile?.id!=='string'))
    throw new Error('Invalid coastline manifest')
  return data
}
function readTile(data,id){
  if(data?.schema!==1||data.id!==id||data.scale!==1_000_000||!Array.isArray(data.lines))throw new Error('Invalid coastline tile')
  return data.lines.map(line=>{
    if(!Array.isArray(line)||line.length!==2||![1,0,-1].includes(line[0])||!Array.isArray(line[1])||line[1].length<2)
      throw new Error('Invalid coastline line')
    return {waterRight:line[0],points:line[1].map(point=>{
      if(!Array.isArray(point)||point.length!==2||!point.every(Number.isSafeInteger)||
        Math.abs(point[0])>180*data.scale||Math.abs(point[1])>90*data.scale)throw new Error('Invalid coastline point')
      return [point[0]/data.scale,point[1]/data.scale]
    })}
  })
}

export function createCoastClient({base=import.meta.env?.BASE_URL??'/',fetcher=(path,options)=>fetch(path,options)}={}){
  const prefix=base.replace(/\/?$/,'/')+'coastline/'
  const tileCache=new Map(),pending=new Map()
  let manifest
  async function json(file){
    const res=await fetcher(prefix+file,{credentials:'omit',referrerPolicy:'no-referrer'})
    if(!res.ok)throw new Error('Coastline asset unavailable')
    return res.json()
  }
  function tileData({file,id}){
    if(tileCache.has(file)){
      const tile=tileCache.get(file)
      tileCache.delete(file);tileCache.set(file,tile)
      return Promise.resolve(tile)
    }
    if(pending.has(file))return pending.get(file)
    const work=json(file).then(data=>{
      const tile=readTile(data,id)
      tileCache.set(file,tile)
      if(tileCache.size>24)tileCache.delete(tileCache.keys().next().value)
      return tile
    }).finally(()=>pending.delete(file))
    pending.set(file,work)
    return work
  }
  return {async load(location){
    const {latitude,longitude}=location??{}
    if(!Number.isFinite(latitude)||!Number.isFinite(longitude)||Math.abs(latitude)>=85||Math.abs(longitude)>180)
      return {status:'unavailable',reason:'no-coverage'}
    let catalog
    try{
      manifest??=json('manifest.json').then(readManifest).catch(error=>{manifest=null;throw error})
      catalog=await manifest
      const tile=coveredTile(catalog.tiles,latitude,longitude)
      if(!tile)return {status:'unavailable',reason:'no-coverage'}
      return estimateCoast(location,await tileData(tile),{source:coastSource,version:catalog.version})
    }catch{return {status:'unavailable',reason:'asset-unavailable',source:catalog&&coastSource,version:catalog?.version}}
  }}
}

export const coastClient=createCoastClient()

export function observeCoast(client,target,onResult){
  let current=true
  Promise.resolve().then(()=>client.load(target)).then(result=>{if(current)onResult(result)},
    ()=>{if(current)onResult({status:'unavailable',reason:'asset-unavailable'})})
  return ()=>{current=false}
}
