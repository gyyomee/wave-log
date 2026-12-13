import test from 'node:test'
import assert from 'node:assert/strict'
import {verifiedSpot,reviewedSpots,fromBearing,relativeWind} from '../src/recommendations/spotEnvironment.js'
import {assessEnvironment} from '../src/recommendations/environment.js'

const location={key:'fixture',latitude:0,longitude:0}
const spot={locationKey:'fixture',latitude:0,longitude:0,seawardBearing:359,verification:'verified',
  verifiedAt:'2026-10-01',source:{name:'Synthetic fixture',url:'https://example.test/method'},scope:{description:'Synthetic shore',radiusKm:.5}}
const row={wave_height:1,wave_period:10,wind_speed_kn:8,wind_direction:359,wind_gust_kn:11,
  swell_height:1,swell_period:10,swell_direction:4,secondary_swell_height:.5,secondary_swell_period:8,secondary_swell_direction:180,wind_wave_height:.3}
const evaluate=(patch={},meta=spot)=>assessEnvironment({...row,...patch},{location,registry:[meta]})
test('orientation needs a single reviewed match with provenance, location identity and coordinates inside scope',()=>{
  assert.equal(reviewedSpots.length,0)
  assert.equal(verifiedSpot(location),null)
  assert.equal(verifiedSpot(location,[spot]),spot)
  assert.equal(verifiedSpot(location,[spot,spot]),null)
  for(const bad of [{...spot,verification:'unverified'},{...spot,source:null},{...spot,latitude:1},{...spot,locationKey:'other'}])assert.equal(verifiedSpot(location,[bad]),null)
  assert.deepEqual(evaluate({},null),assessEnvironment(row))
  assert.equal(assessEnvironment(row).coverage.orientationAvailable,false)
})
test('wind uses FROM bearings with circular wrap, calm handling and no excessive offshore reward',()=>{
  assert.equal(fromBearing(360,'FROM'),0)
  assert.equal(fromBearing(179,'TO'),359)
  assert.equal(fromBearing(90,'unknown'),null)
  assert.deepEqual(relativeWind({direction:1,convention:'FROM',speed:8},359),{kind:'onshore',angle:2})
  assert.equal(evaluate().spot.wind.kind,'onshore')
  assert.equal(evaluate({wind_direction:89}).spot.wind.kind,'sideshore')
  assert.equal(evaluate({wind_direction:179}).spot.wind.kind,'offshore')
  assert.equal(evaluate({wind_direction:null}).spot.wind,null)
  assert.equal(evaluate({wind_speed_kn:0,wind_direction:null}).spot.wind.kind,'calm')
  assert.ok(evaluate().score<assessEnvironment(row).score)
  assert.equal(evaluate({wind_direction:179,wind_speed_kn:25}).status,'poor')
  assert.equal(evaluate({wind_direction:179,wind_gust_kn:30}).status,'poor')
})
test('coast-relative swell is informational; sectors need independent evidence and tide is never scored',()=>{
  const unknown=evaluate()
  assert.equal(unknown.spot.swell.primary.approach,5)
  assert.equal(unknown.spot.swell.primary.exposure,'unknown')
  const observed=evaluate({}, {...spot,swellExposure:{verification:'verified',source:spot.source,sectors:[{start:345,end:10}]},tide:{height:123}})
  assert.equal(observed.spot.swell.primary.exposure,'in-sector')
  assert.equal(observed.spot.swell.secondary.exposure,'outside-sector')
  assert.equal(observed.spot.tideScored,false)
  assert.equal(observed.score,unknown.score)
  assert.equal(evaluate({swell_period:null}).spot.swell.primary.period,null)
  assert.equal(evaluate({swell_height:0}).spot.swell.primary,null)
})
test('estimated geometry is distinct from verified metadata, with stricter onshore-only scoring',()=>{
  const coast={status:'estimated',coordinates:{latitude:0,longitude:0},source:{name:'coast'},seawardBearing:359,scoringEligible:true}
  const apply=(input=row,opts={})=>assessEnvironment(input,{location,coast,...opts})
  const base=assessEnvironment(row),estimated=apply(),override=apply(row,{registry:[spot]})
  assert.equal(estimated.orientation.status,'estimated')
  assert.equal(estimated.spot.wind.kind,'onshore')
  assert.equal(estimated.spot.swell.primary.approach,5)
  assert.equal(estimated.spot.swell.primary.exposure,'unknown')
  assert.equal(override.orientation.status,'verified')
  assert.ok(override.score<estimated.score)
  assert.ok(Math.abs(base.score-estimated.score-.04*(8/18)*.4)<1e-10)
  assert.equal(apply(row,{coast:{...coast,scoringEligible:false}}).score,base.score)
  for(const input of [{...row,wind_direction:null},{...row,wind_speed_kn:null},{...row,wind_direction:179,wind_speed_kn:25},{...row,wind_gust_kn:32},{...row,wind_speed_kn:1}]){
    const actual=apply(input),ordinary=assessEnvironment(input)
    assert.equal(actual.status,ordinary.status)
    assert.equal(actual.score,ordinary.score)
  }
  for(const bad of [{status:'ambiguous'},{status:'unavailable'},{...coast,coordinates:{latitude:1,longitude:0}}]){
    const value=apply(row,{coast:bad})
    assert.equal(value.score,base.score)
    assert.equal(value.coverage.orientationAvailable,false)
    assert.equal(value.spot.swell,null)
  }
})
