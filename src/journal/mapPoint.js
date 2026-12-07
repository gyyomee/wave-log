export function mapPoint(value) {
  if(!value || value.latitude==null || value.longitude==null || value.latitude==='' || value.longitude==='')return null
  const latitude=Number(value.latitude),longitude=Number(value.longitude)
  return Number.isFinite(latitude) && Number.isFinite(longitude) && Math.abs(latitude)<=85 && Math.abs(longitude)<=180 ? {latitude,longitude} : null
}
