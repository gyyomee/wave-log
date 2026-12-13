// Add reviewed entries here only after verifying the beach, provenance and geographic scope.
export const reviewedSpots=Object.freeze([])
const angle=value=>Number.isFinite(value)&&value>=0&&value<=360
const point=({latitude,longitude}={})=>Number.isFinite(latitude)&&Math.abs(latitude)<=90&&Number.isFinite(longitude)&&Math.abs(longitude)<=180
const normalize=value=>((value%360)+360)%360
export function fromBearing(value,convention) {
  return angle(value)&&['FROM','TO'].includes(convention)?normalize(value+(convention==='TO'?180:0)):null
}
export function directionSeparation(a,b) {
  return angle(a)&&angle(b)?Math.min(Math.abs(a-b),360-Math.abs(a-b)):null
}
function distance(a,b) {
  const r=Math.PI/180
  const h=Math.sin((a.latitude-b.latitude)*r/2)**2+Math.cos(a.latitude*r)*Math.cos(b.latitude*r)*Math.sin((a.longitude-b.longitude)*r/2)**2
  return 6371*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,h))))
}
export function verifiedSpot(location,registry=reviewedSpots) {
  if(!location?.key||!point(location))return null
  const matching=registry.filter(meta=>meta?.locationKey===location.key && meta.verification==='verified' &&
    typeof meta.source?.name==='string' && meta.source.name.trim() && /^https:\/\//.test(meta.source.url) &&
    Number.isFinite(Date.parse(meta.verifiedAt)) && point(meta) && angle(meta.seawardBearing) &&
    typeof meta.scope?.description==='string' && meta.scope.description.trim() &&
    Number.isFinite(meta.scope.radiusKm) && meta.scope.radiusKm>0 && meta.scope.radiusKm<=2 && distance(meta,location)<=meta.scope.radiusKm)
  return matching.length===1?matching[0]:null
}
export function relativeWind({direction,convention,speed},seawardBearing) {
  if(!Number.isFinite(speed)||speed<0||speed>300)return null
  if(speed<2)return {kind:'calm',angle:null}
  const separation=directionSeparation(fromBearing(direction,convention),seawardBearing)
  if(separation==null)return null
  return {kind:separation<=45?'onshore':separation>=135?'offshore':'sideshore',angle:separation}
}
function inSector(bearing,{start,end}) {
  const a=normalize(start),b=normalize(end)
  return a<=b?bearing>=a&&bearing<=b:bearing>=a||bearing<=b
}
export function spotFactors(row,meta) {
  if(!meta)return {wind:null,swell:null,tideScored:false}
  const wind=relativeWind({direction:row.wind_direction,convention:'FROM',speed:row.wind_speed_kn},meta.seawardBearing)
  const sectors=meta.swellExposure?.verification==='verified' && meta.swellExposure.source?.name && /^https:\/\//.test(meta.swellExposure.source.url)
    && Array.isArray(meta.swellExposure.sectors)
    ? meta.swellExposure.sectors.filter(sector=>angle(sector?.start)&&angle(sector?.end)):null
  function swellComponent(direction,height,period){
    const bearing=fromBearing(direction,'FROM')
    if(bearing==null || height===0)return null
    return {approach:directionSeparation(bearing,meta.seawardBearing),
      height:Number.isFinite(height)&&height>0?height:null,period:Number.isFinite(period)&&period>0?period:null,
      exposure:sectors?.length?(sectors.some(sector=>inSector(bearing,sector))?'in-sector':'outside-sector'):'unknown'}
  }
  const swell={primary:swellComponent(row.swell_direction,row.swell_height,row.swell_period),
    secondary:swellComponent(row.secondary_swell_direction,row.secondary_swell_height,row.secondary_swell_period)}
  return {wind,swell,tideScored:false}
}
