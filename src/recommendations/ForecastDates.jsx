export default function ForecastDates({days,day,onChange,archived=false}) {
  return <div className="forecast-date-navigation">
    <h3>7일 예보</h3>
    <div className="forecast-dates" role="group" aria-label="7일 예보 날짜">
      {Array.from({length:7},(_,i)=><button type="button" key={i} aria-pressed={day===i} onClick={()=>onChange(i)} onFocus={e=>e.currentTarget.scrollIntoView({block:'nearest',inline:'nearest'})}>
        <span>{archived ? '저장된 예보' : i===0 ? '오늘' : i===1 ? '내일' : i+'일 후'}</span>
        <small>{days ? days[i] : '스팟 현지 날짜'}</small>
      </button>)}
    </div>
  </div>
}
