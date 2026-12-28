// A shortened reference needs the exchange's final-bar timestamp, carried by the
// authenticated sender. The ten-day AVR continues to use full 78-bar sessions.
const coverageClock = new Intl.DateTimeFormat('en-CA', {timeZone:'America/New_York',
  year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'});
export function validPriorCoverage(snapshot) {
  const {prior_ny_count: count, prior_ny_date: date, prior_exchange_close: close, avr_dates: dates} = snapshot;
  if (!Array.isArray(dates) || dates.length !== 10) return false;
  if (count === 78) return !close && dates[9] === date;
  if (!Number.isInteger(count) || count < 1 || count >= 78 || typeof close !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:00(?:\.000)?Z$/.test(close) || !(dates[9] < date)) return false;
  const ms = Date.parse(close);
  if (!Number.isFinite(ms)) return false;
  const p = Object.fromEntries(coverageClock.formatToParts(ms).map(v => [v.type,v.value]));
  return [p.year,p.month,p.day].join('-') === date && Number(p.hour)*60+Number(p.minute) === 570+5*count;
}

// Exchange holidays are candidates only. Missing observations alone never
// authorize an older BBOX. CME Globex hours: https://www.cmegroup.com/trading-hours
function dayBefore(date) {
  return new Date(Date.parse(date+'T12:00:00Z')-86400000).toISOString().slice(0,10);
}
function priorBusinessDay(date) {
  let d=dayBefore(date);
  while([0,6].includes(new Date(d+'T12:00Z').getUTCDay())) d=dayBefore(d);
  return d;
}

// Gregorian computus. Do the calendar arithmetic at noon UTC, never by
// subtracting a day from a New York timestamp across a DST change.
function goodFriday(y) {
  const f=Math.floor,a=y%19,b=f(y/100),c=y%100;
  const h=(19*a+b-f(b/4)-f((b-f((b+8)/25)+1)/3)+15)%30;
  const l=(32+2*(b%4)+2*f(c/4)-h-c%4)%7;
  const n=h+l-7*f((a+11*h+22*l)/451)+114;
  return new Date(Date.UTC(y,f(n/31)-1,n%31-1,12)).toISOString().slice(0,10);
}
export function closureCandidate(date) {
  const d=new Date(date+'T12:00Z'),dow=d.getUTCDay(),md=date.slice(5);
  if(!Number.isFinite(+d)||dow===0||dow===6)return false;
  return md==='01-01'||md==='12-25'||(dow===1&&(md==='01-02'||md==='12-26'))||
    (dow===5&&(md==='12-24'||date===goodFriday(d.getUTCFullYear())));
}

function nyGapStamp(ms) {
  if(!Number.isSafeInteger(ms)||ms%300000||ms<0||ms>8640000000000000)return null;
  const p=Object.fromEntries(coverageClock.formatToParts(ms).map(v=>[v.type,v.value]));
  return {date:[p.year,p.month,p.day].join('-'),minute:Number(p.hour)*60+Number(p.minute)};
}

// Only one skipped weekday is supported. Four times, in epoch milliseconds:
// preceding NY daily close, most recent completed daily close, corresponding
// actual 5m exchange last bar close and the following exchange first bar open.
export function validReferenceDate(s,market,date,previous=priorBusinessDay(date)) {
  if(date==='2026-12-28' && !Object.hasOwn(s,'prior_gap')){
    // Preserve already frozen recovery records from before the sender upgrade.
    const count={CL:51,NQ:45,ES:45,GC:51}[market];
    return s.prior_ny_date==='2026-12-24' && s.prior_ny_count===count &&
      s.avr_dates?.[9]==='2026-12-23' && validPriorCoverage(s);
  }
  if(s.prior_ny_date===previous)return !Object.hasOwn(s,'prior_gap');
  if(!closureCandidate(previous)||s.prior_ny_date!==priorBusinessDay(previous)||
    !Array.isArray(s.prior_gap)||s.prior_gap.length!==4||!validPriorCoverage(s))return false;
  const [ref,daily,last,first]=s.prior_gap, close=nyGapStamp(ref), end=nyGapStamp(daily), start=nyGapStamp(first);
  if(!close||!end||!start||ref>daily||daily!==last||last>=first||
     close.date!==s.prior_ny_date||start.date!==dayBefore(date)||start.minute!==1080)return false;
  if(s.prior_ny_count===78 ? close.minute!==1020 : ref!==Date.parse(s.prior_exchange_close))return false;
  // Some Good Fridays have trading only before the NY reference window.
  return ref===daily||(previous===goodFriday(Number(previous.slice(0,4)))&&
    end.date===previous&&end.minute>0&&end.minute<=570);
}
