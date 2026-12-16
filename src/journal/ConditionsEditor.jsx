import { changeCondition,conditionFields } from './conditionModel'
import { localParts } from '../lib/timezones'
import TideEditor from './TideEditor'
import DirectionPicker from './DirectionPicker'
import { savedFields } from './savedConditions'
import { timestampValues, editTimestamp, canResetCondition, resetTimestamp } from './timestampEdits'
import resetIcon from '../assets/rotate-ccw.svg'
import { windFromInput, windToDisplay, windAudit } from '../lib/windUnits'
import { usePreferences } from '../preferences/PreferencesContext'
import WindUnitControl from '../preferences/WindUnitControl'
import ConditionCards, {useCompactConditions,conditionLabel} from './ConditionCards'
export const CompassDirectionInput=DirectionPicker
export default function ConditionsEditor({data}) {
  const {state,setState}=data
  const parts=value=>localParts(value,data.timezone || 'UTC')
  const {unit}=usePreferences()
  const compact=useCompactConditions()
  const forecasts=state._forecast || []
  const labelFor=key=>{
    const spec=conditionFields[key]
    return conditionLabel(key)+(!spec.direction ? ' ('+(key==='wind_speed' ? unit : spec.unit)+')' : '')
  }
  function renderInput(forecast,key) {
    const spec=conditionFields[key],row=timestampValues(state,forecast)
    const name=conditionLabel(key)+' '+parts(forecast.forecast_at).date+' '+parts(forecast.forecast_at).time
    const change=value=>setState(old=>editTimestamp(old,forecast,key,key==='wind_speed' ? windFromInput(value,unit) : value,data.ctx))
    const displayValue=key==='wind_speed' && row[key]!=null ? Number(windToDisplay(row[key],unit).toFixed(6)) : row[key]
    const canReset=canResetCondition(row,key)
    return <div className="condition-input-row">{spec.direction ? <DirectionPicker label={name} value={row[key]} onChange={change}/> : <input aria-label={name+(key==='wind_speed' ? ' ('+unit+')' : '')} type="number" step="any" min={spec.min} max={key==='wind_speed' ? windToDisplay(spec.max,unit) : spec.max} placeholder="-" value={displayValue ?? ''} onChange={e=>change(e.target.value===''?null:Number(e.target.value))}/>}
      <button className="condition-reset" type="button" disabled={!canReset} aria-label={name+' API 값으로 초기화'} title={canReset ? 'API 값으로 초기화' : row.api_values?.[key]?.value==null ? '초기화할 API 값 없음' : '변경된 값 없음'} onClick={()=>{if(window.confirm('직접 입력한 값을 현재 예측값으로 교체할까요?'))setState(old=>resetTimestamp(old,forecast,key,data.ctx))}}><img src={resetIcon} width="18" height="18" alt="" aria-hidden="true"/></button>
    </div>
  }
  return <section className="conditions-editor"><h3>파도 정보</h3>
    <WindUnitControl/>
    {windAudit(state).length>0 && <p role="status">단위 확인이 필요한 과거 풍속이 있습니다. 원본은 유지되며 통계에서 제외됩니다.</p>}
    {data.loading && <p role="status">파도 정보 불러오는 중...</p>}
    {!data.ranges.length && <>
      <p>시각과 위치를 확인하기 전에는 시간별 예보 없이 환경을 기록할 수 있습니다.</p>
      <div className="form-grid">{savedFields.map(key=>{
        const spec=conditionFields[key],wind=key==='wind_speed'
        const value=wind&&state[key]!=null?windToDisplay(state[key],unit):state[key]
        const change=value=>setState(old=>changeCondition(old,key,wind?windFromInput(value,unit):value))
        return spec.direction?<div key={key}><span>{conditionLabel(key)}</span><DirectionPicker label={conditionLabel(key)} value={value} onChange={change}/></div>:
          <label key={key}>{labelFor(key)}<input type="number" min={spec.min} max={wind?windToDisplay(spec.max,unit):spec.max} step="any" placeholder="-" value={value??''} onChange={e=>change(e.target.value===''?null:Number(e.target.value))}/></label>
      })}</div>
    </>}
    {data.message && <p role="status">{/^(파도|수온|날씨|환경|해당)/.test(data.message) ? data.message : '일부 정보를 가져오지 못했습니다. 직접 입력할 수 있습니다.'}</p>}
    {data.ctx && <button type="button" disabled={data.loading} onClick={data.retry}>다시 조회</button>}
    {compact ? <ConditionCards rows={forecasts.map(row=>({...row,label:parts(row.forecast_at).date+' '+parts(row.forecast_at).time}))} labelFor={labelFor} renderValue={renderInput}/> :
      <div className="condition-edit-scroll"><table className="condition-edit-table"><thead><tr><th scope="col">항목</th>{forecasts.map(row=><th scope="col" key={row.id}>{parts(row.forecast_at).date}<br/>{parts(row.forecast_at).time}</th>)}</tr></thead><tbody>
      {savedFields.map(key=><tr key={key}><th scope="row">{labelFor(key)}</th>{forecasts.map(forecast=><td key={forecast.id}>{renderInput(forecast,key)}</td>)}</tr>)}
      </tbody></table></div>}
    <small>예측값은 실제 현장 상태와 다를 수 있습니다. 방향 이름은 오는 쪽, 화살표는 이동하는 쪽입니다.</small>
    <TideEditor state={state} setState={setState} start={data.start} timezone={data.timezone}/>
  </section>
}
