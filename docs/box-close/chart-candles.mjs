const step = 300000;
const marketSymbol = /(?:^|[^A-Z0-9])((?:CL|NQ|ES|GC)(?:1!?|[FGHJKMNQUVXZ]\d{2,4}))(?=[^A-Z0-9]|$)/;
function symbolOf(text) {
  const symbol=String(text).toUpperCase().match(marketSymbol)?.[1];
  if (!symbol) return null;
  if (/^[A-Z]{2}1!?$/.test(symbol)) return symbol.slice(0,2)+'1!';
  return symbol.length===5 ? symbol.slice(0,3)+'20'+symbol.slice(3) : symbol;
}

function splitLine(text) {
  // Exported indicator column names can enclose commas and doubled quotes.
  const fields = [];
  let field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"' && quoted && text[i+1] === '"') { field += '"'; i++; }
    else if (c === '"') quoted = !quoted;
    else if (c === ',' && !quoted) { fields.push(field.trim()); field = ''; }
    else field += c;
  }
  if (quoted) throw Error('The CSV contains an unfinished quoted field.');
  fields.push(field.trim());
  return fields;
}

function epoch(text) {
  if (/^\d{10}$/.test(text)) return Number(text)*1000;
  if (/^\d{13}$/.test(text)) return Number(text);
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(text) ? Date.parse(text) : NaN;
}

export function validCandle(open, high, low, close) {
  return [open,high,low,close].every(Number.isFinite) && low > 0 &&
    low <= Math.min(open,close) && high >= Math.max(open,close);
}

// Time in a TradingView export is the bar's OPEN. The chart and the studies use its CLOSE.
export function readChartExport(text, {name, contract, snapshot, window, clockClose, asOfMinute, barAt, tick}) {
  const lines = text.trim().replace(/^\uFEFF/,'').split(/\r?\n/);
  const headers = splitLine(lines.shift()).map(x => x.toLowerCase());
  const columns = ['time','open','high','low','close'].map(h => headers.indexOf(h));
  if (columns.includes(-1)) throw Error('Choose a TradingView CSV with time, open, high, low and close.');
  const symbolColumn = headers.findIndex(h => h === 'symbol' || h === 'ticker');
  const symbol = symbolOf(contract), fileSymbol = symbolOf(name);
  if (!symbol || (fileSymbol && fileSymbol !== symbol) || (!fileSymbol && symbolColumn < 0))
    throw Error('Choose a five-minute export for '+contract+' with the contract in its filename or symbol column.');
  const anchor=Date.parse(snapshot.as_of), start=window.minute, end=window.endMinute;
  const rows = new Map();
  let previous, fiveMinutePair = false;
  for (const line of lines) {
    if (!line.trim()) continue;
    const fields = splitLine(line);
    if (symbolColumn >= 0 && symbolOf(fields[symbolColumn]) !== symbol)
      throw Error('The CSV symbol does not match '+contract+'.');
    const stamp = epoch(fields[columns[0]]);
    if (!Number.isFinite(stamp) || stamp%step || (previous !== undefined && stamp <= previous))
      throw Error('Use five-minute bars in time order, with UNIX timestamps or an explicit time zone.');
    if (stamp-previous === step) fiveMinutePair=true;
    previous=stamp;
    const minute=start+(stamp-anchor)/60000+5;
    if (minute<=start || minute>end || minute>asOfMinute) continue;
    const values=columns.slice(1).map(i=>fields[i]?.trim() ? Number(fields[i]) : NaN);
    if (!validCandle(...values) || values.some(v=>Math.abs(v/tick-Math.round(v/tick))>1e-6))
      throw Error('One or more candle prices are invalid for '+contract+'.');
    const [o,h,l,c]=values, observed=clockClose?.(minute), archived=barAt?.(minute);
    const differs=(a,b)=>Number.isFinite(a) && Math.abs(a-b)>tick/2;
    if ((minute===start+5 && differs(snapshot.reference_price,o)) || differs(observed,c) ||
        (archived && (differs(archived.high,h) || differs(archived.low,l) || differs(archived.close,c))))
      throw Error('The export and this SessionPath window have different prices. Check the contract and price adjustment.');
    rows.set(minute,{open:o,high:h,low:l,close:c});
  }
  if (!fiveMinutePair) throw Error('The export needs adjacent five-minute bars to verify its interval.');
  if (!rows.size) throw Error('This export contains no completed candles for the selected date and window.');
  return rows;
}

export function chartBars(context, imported, privateBars) {
  const {window,asOfMinute,barAt,record}=context, rows=[];
  for(let t=window.minute+5;t<=Math.min(window.endMinute,asOfMinute);t+=5) {
    const personal=privateBars?.get(t);
    const local=imported?.get(t);
    const bar=personal?.open!=null ? personal : local ?? personal ?? barAt?.(t);
    if(!bar || ![bar.high,bar.low,bar.close].every(Number.isFinite) || bar.low>bar.close || bar.high<bar.close)continue;
    // The very first candle opens at the verified decision price. A previous close is never an opening print.
    const opening=bar.open ?? (t===window.minute+5 ? record.snapshot.reference_price : null);
    rows.push({time:t,open:validCandle(opening,bar.high,bar.low,bar.close)?opening:null,high:bar.high,low:bar.low,close:bar.close});
  }
  return rows;
}
