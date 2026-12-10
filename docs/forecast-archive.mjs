// Forecast archives share the same verified decision inputs. Only the cohort changes.
const archiveChanged = 'sessionpath:forecast-archive';
const storageKey = 'sessionpath-forecast-archive-start';
const behaviorLabels = {
  higher: 'Higher finish', lower: 'Lower finish', flat: 'Little net change',
  recover: 'Trend down then recover', fade: 'Trend up then fade',
};
let archive = '2022';
let requestState = 'idle';
let selectedMarket;
let supplemental;
let rollingRanges;
let select;

export function forecastArchiveState() {
  return {start: archive, status: archive === '2016' ? requestState : 'ready'};
}

async function receive(file) {
  const response = await fetch(new URL(file, import.meta.url));
  if (!response.ok) throw new Error('Forecast archive unavailable');
  return response.json();
}

function notify() {
  document.dispatchEvent(new Event(archiveChanged));
}

async function loadSupplement() {
  if (requestState === 'loading' || requestState === 'ready') return;
  requestState = 'loading';
  notify();
  try {
    const data = await receive('history-range/' + selectedMarket + '-2016.json');
    if (data.version !== 1 || data.market !== selectedMarket || !data.windows) throw new Error('Invalid forecast archive');
    supplemental = data.windows;
    requestState = 'ready';
  } catch {
    requestState = 'error';
  }
  notify();
}

export function mountForecastArchive(market) {
  selectedMarket = market;
  try { archive = localStorage.getItem(storageKey) === '2016' ? '2016' : '2022'; } catch {}
  select = document.createElement('select');
  select.id = 'forecast-archive-start';
  select.setAttribute('aria-label', 'Forecast archive');
  select.title = 'Historical dates used to fit the SessionPath box';
  select.add(new Option('2022–2026', '2022'));
  select.add(new Option('2016–2026', '2016'));
  select.value = archive;
  select.addEventListener('change', () => {
    archive = select.value;
    try { localStorage.setItem(storageKey, archive); } catch {}
    if (archive === '2016' && requestState !== 'ready') void loadSupplement();
    else notify();
  });
  if (archive === '2016') void loadSupplement();
  void receive('history-range/' + market + '-volatility.json').then(rows => {
    if (Array.isArray(rows)) rollingRanges = rows;
    notify();
  }).catch(() => {});
  return select;
}

export function recentVolatility(snapshot, date) {
  if (!rollingRanges || !(snapshot.avr > 0) || !(snapshot.reference_price > 0)) return '';
  const earlier = rollingRanges.filter(([day]) => day < date);
  if (earlier.length < 60) return '';
  const value = 100 * snapshot.avr / snapshot.reference_price;
  let rank = 0;
  for (const [, observed] of earlier) {
    if (observed < value) rank++;
    if (observed === value) rank += .5;
  }
  const percentile = Math.round(100 * rank / earlier.length);
  const label = percentile <= 25 ? 'Calm' : percentile >= 75 ? 'Volatile' : 'Typical';
  return label + ' recent range · ' + Number(snapshot.avr.toFixed(3)) + ' pt AVR · P' + percentile;
}

export function earlierForecastRows(start, end) {
  if (archive !== '2016' || requestState !== 'ready') return [];
  return (supplemental[start + ':' + end] ?? []).map((entry, i) => {
    const [date,rangeAvr,upAvr,downAvr,bboxPosition,closeInRunningRange,behavior,
      nextHighAvr,down,extensionUpAvr,extensionDownAvr,asiaBox,asiaOwn,londonBox,londonOwn,
      asiaShape,londonShape,shape] = entry;
    const day = {date,year:Number(date.slice(0,4)),index:-1-i,tags:[],knownTags:[],
      phaseTags:['ASIA:'+asiaShape,'LONDON:'+londonShape,'NY:'+shape]};
    const row = {dayIndex:day.index,rangeAvr,upAvr,downAvr,bboxPosition,closeInRunningRange,
      behavior:behaviorLabels[behavior],nextHighAvr,nextLowAvr:-down,extensionUpAvr,extensionDownAvr};
    return {day,row,asiaBox,asiaOwn,londonBox,londonOwn,shape};
  });
}

export function watchForecastArchive(listener) {
  document.addEventListener(archiveChanged, listener);
}
