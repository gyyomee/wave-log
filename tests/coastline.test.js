import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,stat} from 'node:fs/promises'
import {gzipSync} from 'node:zlib'
import {coastRules,estimateCoast} from '../src/recommendations/coastGeometry.js'
import {createCoastClient,coveredTile,observeCoast} from '../src/recommendations/coastData.js'
import {directionSeparation} from '../src/recommendations/spotEnvironment.js'

const here={latitude:0,longitude:0}
function wgs(x,y,{latitude=0,longitude=0}={}){
  const lon=longitude+x/(111195*Math.cos(latitude*Math.PI/180))
  return [((lon+180)%360+360)%360-180,latitude+y/111195]
}
const way=(path,{side=1,origin=here}={})=>({waterRight:side,points:path.map(([x,y])=>wgs(x,y,origin))})
const axis=(fn,{step=50,span=1800}={})=>Array.from({length:1+2*span/step},(_,i)=>fn(i*step-span))
const northLine=axis(i=>[0,i])
const straight=(location=here)=>way(northLine,{origin:location})

test('east, west, north and south are normals to directed WGS84 coastline, not wind travel bearings',()=>{
  for(const [path,side,expected] of [[northLine,1,90],[northLine, -1,270],
    [axis(i=>[i,0]),1,180],[axis(i=>[-i,0]),1,0]]){
    const result=estimateCoast(here,[way(path,{side})])
    assert.equal(result.status,'estimated')
    assert.equal(result.scoringEligible,true)
    assert.ok(directionSeparation(result.seawardBearing,expected)<.01)
    assert.deepEqual(result.chords.map(c=>c.scale),coastRules.scales)
  }
  const base=estimateCoast(here,[straight()])
  const reversed=estimateCoast(here,[way(northLine.slice().reverse(),{side:-1})])
  assert.equal(reversed.seawardBearing,base.seawardBearing)
  assert.equal(estimateCoast(here,[way(northLine,{side:0})]).reason,'land-water-uncertain')
  assert.equal(estimateCoast(here,[straight(),way(northLine,{side:-1})]).reason,'land-water-uncertain')
})

test('the tangent uses connected chunks, merges coincident vertices, and rejects resolution or gaps',()=>{
  const cut=northLine.length>>1
  const split=[way(northLine.slice(0,cut+1)),way(northLine.slice(cut)),way([northLine[cut],northLine[cut]])]
  assert.equal(estimateCoast(here,split).status,'estimated')
  const gap=[way(northLine.slice(0,cut+3)),way(northLine.slice(cut+4))]
  assert.equal(estimateCoast(here,gap).status,'ambiguous')
  assert.equal(estimateCoast(here,[way(axis(i=>[0,i],{span:2000,step:400}))]).reason,'sparse-geometry')
  assert.equal(estimateCoast(here,[{waterRight:1,points:[[0,0],[Infinity,0],[0,91]]}]).status,'unavailable')
  assert.equal(estimateCoast(here,[]).status,'unavailable')
})

test('curves can be estimated, while sharp headlands and inlets do not become stable orientations',()=>{
  const smooth=way(axis(i=>[i*i*.00007,i]))
  assert.equal(estimateCoast(here,[smooth]).status,'estimated')
  const headland=way(axis(i=>[Math.abs(i)*.9,i]))
  assert.equal(estimateCoast(here,[headland]).reason,'unstable-coastline')
  const riverMouth=way([...northLine.filter(p=>p[1]<-50),[0,-50],[-220,-50],[-220,50],[0,50],...northLine.filter(p=>p[1]>50)])
  assert.equal(estimateCoast(here,[riverMouth]).status,'ambiguous')
})

test('harbor walls, nearby parallel shores, narrow peninsulas and compact island circuits withhold direction',()=>{
  const wall=way(axis(i=>[140,i]))
  assert.equal(estimateCoast(here,[straight(),wall]).reason,'nearby-shore-or-barrier')
  const rival=way(axis(i=>[65,i]))
  assert.equal(estimateCoast(here,[straight(),rival]).reason,'competing-coastlines')
  const peninsula=way(axis(i=>[-200,-i]))
  assert.equal(estimateCoast(here,[straight(),peninsula]).reason,'nearby-shore-or-barrier')
  const compact=way([[0,-70],[0,0],[0,70],[-90,70],[-90,0],[-90,-70],[0,-70]])
  assert.equal(estimateCoast(here,[compact]).reason,'compact-island-or-loop')
  const moreDistantWall=way(axis(i=>[700,i]))
  const result=estimateCoast(here,[straight(),moreDistantWall])
  assert.equal(result.status,'estimated')
  assert.equal(result.scoringEligible,false)
})

test('land and sea distances differ, high latitudes use a metric longitude scale, and antimeridian joins',()=>{
  const at=(x,y,origin)=>{const [longitude,latitude]=wgs(x,y,origin);return {longitude,latitude}}
  assert.equal(estimateCoast(at(-300,0),[straight()]).reason,'far-from-coast')
  assert.equal(estimateCoast(at(401,0),[straight()]).reason,'far-from-coast')
  assert.equal(estimateCoast(at(250,0),[straight()]).scoringEligible,false)
  const polar={latitude:70,longitude:30}
  assert.ok(Math.abs(estimateCoast(at(100,0,polar),[straight(polar)]).distance-100)<1)
  const anti={latitude:4,longitude:179.999}
  const across=way(axis(i=>[-i,0]),{origin:anti})
  assert.ok(across.points.some(([lon])=>lon<0))
  const normal=estimateCoast(anti,[across])
  assert.equal(normal.status,'estimated')
  assert.ok(directionSeparation(normal.seawardBearing,0)<.01)
  assert.equal(coveredTile([{bounds:[179.5,3,180,5]}],4,-180).bounds[2],180)
})

const dir=new URL('../public/coastline/',import.meta.url)
const manifest=JSON.parse(await readFile(new URL('manifest.json',dir)))
function fileClient(fetcher){
  return createCoastClient({base:'/wave-log/',fetcher:fetcher??(async url=>({ok:true,json:async()=>JSON.parse(await readFile(new URL(url.split('/').at(-1),dir)))}))})
}
test('published catalog and files have pinned real inputs, five limited regions, bounded sizes and checked line sides',async()=>{
  assert.equal(manifest.schema,1)
  assert.equal(manifest.crs,'EPSG:4326')
  assert.equal(manifest.license,'ODbL-1.0')
  for(const source of Object.values(manifest.sources)){
    assert.match(source.url,/^https:\/\/osmdata\.openstreetmap\.de\/download\//)
    assert.match(source.sha256,/^[a-f0-9]{64}$/)
    assert.ok(source.bytes>100_000_000)
  }
  assert.equal(new Set(manifest.tiles.map(tile=>tile.region)).size,5)
  for(const tile of manifest.tiles){
    const file=new URL(tile.file,dir)
    assert.equal((await stat(file)).size,tile.bytes)
    assert.ok(tile.bytes<100_000)
    assert.ok(Math.abs(gzipSync(await readFile(file),{level:9}).length/tile.gzipBytes-1)<.05)
    const data=JSON.parse(await readFile(file))
    const tally=data.lines.reduce((tot,[side,points])=>({...tot,[side]:(tot[side]??0)+points.length-1}),{})
    assert.deepEqual(tally,tile.segments)
  }
  const baler=manifest.tiles.filter(tile=>tile.id.startsWith('baler-'))
  assert.equal(coveredTile(baler,15.76,121.6399).id,'baler-0-0')
  assert.equal(coveredTile(baler,15.76,121.6401).id,'baler-1-0')
})

test('real shore points give grounded approximate bearings or hold back on insufficient geometry',async()=>{
  const client=fileClient()
  const cases=[
    [15.762022,121.568156,'estimated',56.58,true],       // Sabang beach photo coordinate.
    [-8.7207,115.1693,'estimated',261.14,false],          // GeoNames Pantai Kuta.
    [37.9755,128.7633,'competing-coastlines'],
    [33.5559,126.7961,'disconnected-or-incomplete'],
    [35.341,140.395,'unstable-coastline'],
    [15.75833,121.5625,'far-from-coast'],
  ]
  for(const [latitude,longitude,expected,angle,scoring] of cases){
    const result=await client.load({latitude,longitude})
    assert.equal(result.reason??result.status,expected)
    if(angle!=null){
      assert.ok(directionSeparation(result.seawardBearing,angle)<.1)
      assert.equal(result.scoringEligible,scoring)
    }else assert.equal(result.seawardBearing,undefined)
  }
})

test('loading fetches only one required tile, shares concurrent requests, skips unsupported regions and retries a missing asset',async()=>{
  const paths=[]
  let fail=true
  const client=fileClient(async (path,options)=>{
    paths.push(path)
    assert.equal(options.credentials,'omit')
    const file=path.split('/').at(-1)
    if(file!=='manifest.json'&&fail){fail=false;return {ok:false}}
    return {ok:true,json:async()=>JSON.parse(await readFile(new URL(file,dir)))}
  })
  assert.equal(paths.length,0)
  assert.equal((await client.load({latitude:0,longitude:0})).reason,'no-coverage')
  assert.deepEqual(paths,['/wave-log/coastline/manifest.json'])
  const exact={latitude:15.762022,longitude:121.568156}
  const failures=await Promise.all([client.load(exact),client.load(exact)])
  assert.ok(failures.every(result=>result.reason==='asset-unavailable'))
  assert.equal(paths.length,2)
  const successes=await Promise.all([client.load(exact),client.load({...exact,latitude:15.7621})])
  assert.ok(successes.every(result=>result.status==='estimated'))
  assert.equal(paths.length,3)
  assert.equal(paths[1],paths[2])
  await client.load(exact)
  assert.equal(paths.length,3)
})

test('a stale coast load cannot overwrite a new selection, and failed loads leave forecast access independent',async()=>{
  const actions=[]
  const queued=new Map()
  const client={load:point=>new Promise((resolve,reject)=>queued.set(point,{resolve,reject}))}
  const cancel=observeCoast(client,'first',result=>actions.push(result))
  await Promise.resolve()
  cancel()
  observeCoast(client,'second',result=>actions.push(result))
  await Promise.resolve()
  queued.get('first').resolve({status:'estimated'})
  queued.get('second').reject(new Error('offline'))
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(actions,[{status:'unavailable',reason:'asset-unavailable'}])
})
