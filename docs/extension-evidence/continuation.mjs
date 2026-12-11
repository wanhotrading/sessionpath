export const METHODS = {
  three:'03:00–05:00 mean box', five:'05:00–08:30 mean box',
  nyOwnWide:'08:30–16:00 Own Wide mean box', nyOwnExact:'08:30–16:00 Own Exact mean box',
  nyPriorWide:'08:30–16:00 Prior Wide mean box', nyPriorExact:'08:30–16:00 Prior Exact mean box'
};
export function boxAt(minute) {
  if (minute > 180 && minute <= 300) return {start:180, end:300, method:'three'};
  if (minute > 300 && minute <= 510) return {start:300, end:510, method:'five'};
  if (minute > 510 && minute <= 960) return {start:510, end:960, method:'nyOwnWide'};
  return null;
}
export function clock(minute) {
  return String(Math.floor(minute / 60)).padStart(2, '0') + ':' + String(minute % 60).padStart(2, '0');
}
export const plus = (level, increment) => Number((level + increment).toPrecision(15));
const levelText = n => Number(n).toLocaleString('en-US', {useGrouping:false, maximumSignificantDigits:16}) + '×';

function firstPassage(records, denominator, multiple) {
  for (let j = 0; j < records.length; j += 2) {
    if (records[j+1] / denominator >= multiple) return records[j];
  }
  return -1;
}
function closeAt(closes, index, width, side) {
  for (let j = 0; j < closes.length && closes[j] <= index; j += 2) {
    if (closes[j] === index) return (side === 'upper' ? 1 : -1) * closes[j+1] / width;
  }
  return 0;
}
export function extensionCounts(study, q, {halfHour=false} = {}) {
  const box = boxAt(q.minute);
  if (!box || study.schema !== 1 || study.market !== q.market || study.method !== q.method ||
      study.start !== box.start || study.end !== box.end || !Array.isArray(study.rows)) throw Error('This archive does not match the requested market and box.');
  if (!Number.isFinite(q.level) || !Number.isFinite(q.target) || q.level < 1 || q.target <= q.level ||
      !['upper','lower'].includes(q.side) || !['touch','close'].includes(q.mode) || q.minute % 5 ||
      (q.horizon !== 'end' && (!Number.isInteger(q.horizon) || q.horizon <= 0 || q.horizon % 5)) ||
      !/^\d{4}-\d{2}-\d{2}$/u.test(q.asOf)) throw Error('The expansion question is incomplete.');
  if (halfHour && q.mode !== 'touch') throw Error('The wider clock comparison applies to first touches.');
  const slot = Math.floor((q.minute - study.start - 1) / 30);
  const from = halfHour ? study.start + 30*slot + 5 : q.minute;
  const to = halfHour ? Math.min(study.end, study.start + 30*(slot+1)) : q.minute;
  const signalIndex = (q.minute - study.start) / 5 - 1;
  const closeCeiling = Math.min(q.target, plus(q.level, .05));
  const out = {from,to,days:0,matched:0,hit:0,n:0,already:0,short:0,first:null,last:null,closeCeiling};
  for (const [date, width, upper, lower, closes] of study.rows) {
    if (date >= q.asOf) break;
    out.first ??= date; out.last = date; out.days++;
    const records = q.side === 'upper' ? upper : lower;
    let signal = signalIndex;
    if (q.mode === 'touch') {
      signal = firstPassage(records,width,q.level);
      if (signal < 0) continue;
    } else {
      const level = closeAt(closes,signal,width,q.side);
      if (level < q.level || level >= closeCeiling) continue;
    }
    const time = study.start + (signal+1)*5;
    if (time < from || time > to) continue;
    out.matched++;
    const target = firstPassage(records,width,q.target);
    if (target >= 0 && target <= signal) { out.already++; continue; }
    const deadline = q.horizon === 'end' ? study.end : q.deadline ?? time + q.horizon;
    if (deadline > study.end || deadline <= time) { out.short++; continue; }
    out.n++;
    if (target > signal && study.start + (target+1)*5 <= deadline) out.hit++;
  }
  return out;
}
export function wilson(k,n) {
  if (!n) return null;
  const z = 1.959963984540054, p = k/n, z2 = z*z;
  const center = p + z2/(2*n), radius = z*Math.sqrt(p*(1-p)/n + z2/(4*n*n)), scale = 1+z2/n;
  return [Math.max(0,(center-radius)/scale),Math.min(1,(center+radius)/scale)];
}
function evidenceLine(result) {
  const {hit:k,n} = result;
  if (!n) return 'No eligible historical days. There is no estimate for this setup.';
  const range = wilson(k,n).map(value => Math.round(value*100)+'%').join('–');
  const count = k+' of '+n+' eligible days reached the target';
  if (n < 10) return count+'. Too few cases for a dependable percentage. The approximate 95% interval is '+range+'.';
  return count+' ('+(100*k/n).toFixed(1)+'%). '+(n < 30 ? 'Small sample. ' : '')+'The approximate 95% interval is '+range+'.';
}
export function extensionReply(study, q) {
  const exact = extensionCounts(study,q);
  const deadline = q.horizon === 'end' ? 'by the box close at '+clock(study.end) : q.deadline != null ? 'by '+clock(q.deadline)+' NY' : 'in the next '+q.horizon+' minutes';
  const subject = q.mode === 'touch' ? 'First touch of '+levelText(q.level) :
    'Completed close from '+levelText(q.level)+' up to, but below, '+levelText(exact.closeCeiling);
  const lines = [
    q.market+' · '+METHODS[q.method]+' · '+q.side+' side',
    subject+' on the candle ending '+clock(q.minute)+' NY. Counting a later touch of '+levelText(q.target)+' on the same side '+deadline+'.',
    evidenceLine(exact)
  ];
  if (exact.already || exact.short) lines.push(exact.matched+' matched the observation. '+exact.already+' had already tagged the target by that candle and '+exact.short+' had insufficient time left.');
  if (exact.days && exact.n < 30 && q.mode === 'touch') {
    const wider = extensionCounts(study,q,{halfHour:true});
    if (wider.n > exact.n) lines.push('For comparison, using candle closes from '+clock(wider.from)+' to '+clock(wider.to)+' NY (including the exact time), '+evidenceLine(wider).replace(/^No /,'no '));
  }
  if (q.defaultTarget || q.defaultHorizon) lines.push('I used '+[q.defaultTarget?'another 0.10× of the full box width':'',q.defaultHorizon?'a 30-minute horizon':''].filter(Boolean).join(' and ')+' as the default. You can change it.');
  if (exact.days) lines.push('The archive includes '+exact.days.toLocaleString('en-US')+' boxes from '+exact.first+' to '+exact.last+'. Each date counts once.');
  else lines.push('There are no archived boxes before '+q.asOf+' for this selection.');
  return lines.join('\n\n');
}
