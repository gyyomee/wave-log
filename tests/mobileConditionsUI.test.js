import test from 'node:test'
import assert from 'node:assert/strict'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createServer} from 'vite'
import {readFile} from 'node:fs/promises'

test('condition cards retain ordered local dates, manual edits, nulls, units and source data',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Cards}=await server.ssrLoadModule('/src/journal/ConditionCards.jsx')
    const {default:SavedTable,SavedValue}=await server.ssrLoadModule('/src/journal/SavedWaveTable.jsx')
    const {forecastRange,forecastState}=await server.ssrLoadModule('/src/journal/forecast.js')
    const {editTimestamp,resetTimestamp,timestampValues}=await server.ssrLoadModule('/src/journal/timestampEdits.js')
    const {savedConditionRows,savedFields}=await server.ssrLoadModule('/src/journal/savedConditions.js')
    const timezone='Pacific/Honolulu',start='2026-12-08T08:00:00Z',end='2026-12-08T12:00:00Z'
    const ctx=JSON.stringify([21,-158,start,end]),ranges=forecastRange(start,end,timezone)
    let state=forecastState({context:ctx,condition_hourly:[{
      fields:savedFields,metadata:{context:ctx,wind_speed_unit:'m/s'},
      rows:ranges.map(row=>({sampled_at:row.forecast_at,wave_height:0,wave_period:9,swell_direction:90,wind_speed:5,wind_direction:0,water_temperature:null,air_temperature:20})),
      raw_response:{hourly_units:{wind_speed_10m:'m/s'},original:'retained'},
    }]},ranges,ctx)
    state=editTimestamp(state,state._forecast[0],'wave_height',1.7,ctx)
    const before=JSON.stringify(state),session={started_at:start,ended_at:end,session_timezone:timezone}
    const rows=savedConditionRows(session,state)
    assert.deepEqual(rows.map(row=>row.label),['2026-12-07 21:00','2026-12-08 00:00','2026-12-08 03:00'])
    const cards=renderToStaticMarkup(React.createElement(Cards,{rows,renderValue:(row,key)=>React.createElement(SavedValue,{field:key,value:row.values[key]})}))
    const desktop=renderToStaticMarkup(React.createElement(SavedTable,{rows}))
    assert.equal((cards.match(/class="condition-sample"/g)||[]).length,3)
    assert.equal((cards.match(/<dt>/g)||[]).length,21)
    assert.doesNotMatch(cards,/<table/)
    assert.match(desktop,/saved-wave-table timed/)
    for(const html of [cards,desktop]) {
      assert.match(html,/1.7m/);assert.match(html,/0m/);assert.match(html,/9.7 kts/)
      assert.match(html,/수온/);assert.match(html,/>-</);assert.match(html,/90°/)
      assert.ok(html.indexOf('2026-12-07 21:00')<html.indexOf('2026-12-08 00:00'))
    }
    assert.equal(JSON.stringify(state),before)
    assert.equal(rows[0].estimates.includes('wave_height'),false)
    assert.equal(rows[1].estimates.includes('wave_height'),true)
    const reset=resetTimestamp(state,state._forecast[0],'wave_height',ctx)
    assert.equal(timestampValues(reset,reset._forecast[0]).wave_height,0)
    assert.deepEqual(reset.condition_hourly,state.condition_hourly)
  } finally {await server.close()}
})

test('date navigation exposes exactly seven local days and changes selection without a second date control',async()=>{
  const server=await createServer({server:{middlewareMode:true,watch:null,hmr:false,ws:false},appType:'custom'})
  try {
    const {default:Dates}=await server.ssrLoadModule('/src/recommendations/ForecastDates.jsx')
    const days=['2026-12-07','2026-12-08','2026-12-09','2026-12-10','2026-12-11','2026-12-12','2026-12-13']
    let selected=0
    const element=Dates({days,day:0,onChange:value=>{selected=value}})
    const buttons=element.props.children[1].props.children
    assert.equal(buttons.length,7)
    buttons[6].props.onClick();assert.equal(selected,6)
    const html=renderToStaticMarkup(React.createElement(Dates,{days,day:selected,onChange(){}}))
    assert.equal((html.match(/<button/g)||[]).length,7)
    assert.equal((html.match(/aria-pressed="true"/g)||[]).length,1)
    assert.match(html,/6일 후/);assert.match(html,/2026-12-13/)
    const relative=renderToStaticMarkup(React.createElement(Dates,{days:null,day:0,onChange(){}}))
    assert.equal((relative.match(/스팟 현지 날짜/g)||[]).length,7)
    const source=await readFile(new URL('../src/recommendations/Recommendations.jsx',import.meta.url),'utf8')
    assert.doesNotMatch(source,/<label>날짜<select/)
    assert.match(source,/<ForecastDates days={days} day={day} onChange={setDay}/)
    // Date selection filters already loaded samples; it must not join the fetching effect dependencies.
    assert.match(source,/\[targets,client,loading,error,minute,refresh\]/)
  } finally {await server.close()}
})

test('compact cards share editor controls and preserve reset touch targets',async()=>{
  const source=await readFile(new URL('../src/journal/ConditionsEditor.jsx',import.meta.url),'utf8')
  assert.match(source,/renderValue={renderInput}/)
  assert.match(source,/{renderInput\(forecast,key\)}/)
  const css=await readFile(new URL('../src/journal/journal.css',import.meta.url),'utf8')
  assert.match(css,/\.condition-sample \.condition-input-row { grid-template-columns: minmax\(0,1fr\) 44px;/)
  assert.match(css,/\.conditions-editor \.condition-reset { width: 44px; height: 44px;/)
})
