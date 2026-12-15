import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Workbook, SpreadsheetFile } from '@oai/artifact-tool';
import { compareEquityMarkets, computeMarket, prepareRows } from '../docs/cot-core.mjs';

const [inputDir, snapshotDate, releaseDate] = process.argv.slice(2);
const isoDay = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;
if (!inputDir || !isoDay(snapshotDate) || !isoDay(releaseDate) || releaseDate < snapshotDate) {
  throw new Error('Usage: node scripts/build-cot-release.mjs <official-json-dir> <snapshot YYYY-MM-DD> <release YYYY-MM-DD>');
}

const outputDir = resolve('docs/data/cot');
const snapshotPath = resolve(outputDir, 'cot-positioning.json');
const legacyEsPath = resolve('docs/es/data/es/cot-positioning.json');
const packet = JSON.parse(await readFile(snapshotPath, 'utf8'));
const tff = {
  asset: ['asset_mgr_positions_long', 'asset_mgr_positions_short', 'asset_mgr_positions_spread'],
  leveraged: ['lev_money_positions_long', 'lev_money_positions_short', 'lev_money_positions_spread'],
  dealer: ['dealer_positions_long_all', 'dealer_positions_short_all', 'dealer_positions_spread_all'],
};
const disaggregated = {
  producer: ['prod_merc_positions_long', 'prod_merc_positions_short'],
  swap: ['swap_positions_long_all', 'swap__positions_short_all', 'swap__positions_spread_all'],
  managed: ['m_money_positions_long_all', 'm_money_positions_short_all', 'm_money_positions_spread'],
};
const common = {
  other: ['other_rept_positions_long', 'other_rept_positions_short', 'other_rept_positions_spread'],
  nonreportable: ['nonrept_positions_long_all', 'nonrept_positions_short_all'],
};
const marketCodes = { CL: '067651', NQ: '20974+', ES: '13874+' };
const sourceByMarket = { CL: '72hh-3qpy', NQ: 'gpe5-46if', ES: 'gpe5-46if' };
const sourceURL = symbol => 'https://publicreporting.cftc.gov/resource/' + sourceByMarket[symbol] + '.json';
const sourceURLCalendar = 'https://www.cftc.gov/MarketReports/CommitmentsofTraders/ReleaseSchedule/index.htm';
const rawNumber = (row, key, integer = true) => {
  assert(row[key] !== undefined && row[key] !== null && String(row[key]).trim(), 'Missing CFTC field: ' + key);
  const value = Number(row[key]);
  assert(Number.isFinite(value) && (!integer || Number.isSafeInteger(value)), 'Invalid CFTC field: ' + key);
  return value;
};

const reports = {};
for (const [symbol, code] of Object.entries(marketCodes)) {
  const raw = JSON.parse(await readFile(resolve(inputDir, symbol + '_official.json'), 'utf8'));
  const fields = { ...(symbol === 'CL' ? disaggregated : tff), ...common };
  const rawByDate = new Map();
  const input = raw.map(row => {
    assert.equal(row.cftc_contract_market_code, code);
    const date = row.report_date_as_yyyy_mm_dd.slice(0, 10);
    assert(!rawByDate.has(date), 'Duplicate CFTC report: ' + date);
    rawByDate.set(date, row);
    return {
      date,
      openInterest: rawNumber(row, 'open_interest_all'),
      participants: Object.fromEntries(Object.entries(fields).map(([id, [long, short, spread]]) => [
        id, {
          long: rawNumber(row, long), short: rawNumber(row, short),
          spreading: spread ? rawNumber(row, spread) : null,
          spreadReported: Boolean(spread),
        },
      ])),
    };
  });
  const rows = prepareRows(input);
  assert.equal(rows.at(-1).date, snapshotDate, symbol + ' has a different snapshot date');
  const prior = packet.markets[symbol];
  assert.equal(prior.marketCode, code);
  const { instrument, name, marketCode, reportFamily, unit, scope } = prior;
  const notes = [
    'Weekly changes use differences between consecutive published position levels.',
    symbol === 'CL'
      ? 'Producer and nonreportable positions have no separate spreading column.'
      : 'Consolidated equivalent contracts are rounded. Reported changes can differ from the subtraction of published levels.',
  ];
  packet.markets[symbol] = computeMarket(rows, {
    instrument, name, marketCode, reportFamily, unit, scope,
    publication: { verified: true, date: releaseDate, scheduledDate: releaseDate },
    quality: { notes },
  });
  const { previousDate, quality } = packet.markets[symbol];
  assert(previousDate, symbol + ' lacks a comparable weekly baseline');
  const tolerance = symbol === 'CL' ? 0 : 3;
  for (const difference of Object.values(quality.reconciliation)) assert(Math.abs(difference) <= tolerance);
  reports[symbol] = { rows, rawByDate };
}
packet.generatedAt = new Date().toISOString();
packet.relative = compareEquityMarkets(packet.markets.NQ, packet.markets.ES);
packet.historyWorkbooks = { CL: 'WTI_COT_Historical.xlsx', NQ: 'ES_NQ_COT.xlsx', ES: 'ES_NQ_COT.xlsx' };
packet.methodology.weeklyFlow = 'Flow % is the change in net position divided by the prior report’s open interest. Check both dates for the elapsed interval.';
packet.methodology.percentile = 'Position ranks use the preceding 52 or 156 reports. Under twice-weekly reporting, flow ranks use earlier observations with the same elapsed interval. Ties count one half.';
packet.methodology.flowSize = 'Flow size ranks use the absolute normalized change. Signed flow ranks retain direction.';

const days = 86400000;
const excelDate = date => (Date.parse(date) - Date.UTC(1899, 11, 30)) / days;
const net = value => value.long - value.short;
const diff = (value, earlier) => earlier == null ? null : value - earlier;
const rounded = (value, digits) => value == null ? null : Number(value.toFixed(digits));
const toWindow = (values, index, length) => index + 1 >= length ? values.slice(index + 1 - length, index + 1) : [];
function score(values, index, length) {
  const window = toWindow(values, index, length);
  if (window.length === 0) return { index: null, z: null, rank: null };
  const current = values[index];
  const min = Math.min(...window);
  const max = Math.max(...window);
  const average = window.reduce((sum, value) => sum + value, 0) / length;
  const deviation = Math.sqrt(window.reduce((sum, value) => sum + (value - average) ** 2, 0) / (length - 1));
  return {
    index: max === min ? null : 100 * (current - min) / (max - min),
    z: deviation ? (current - average) / deviation : null,
    rank: 100 * window.filter(value => value <= current).length / length,
  };
}

const equityGroups = [
  ['asset', 'AM', 'AssetMgr', 'Asset managers'],
  ['leveraged', 'LM', 'LevMoney', 'Leveraged money'],
  ['dealer', 'DL', 'Dealer', 'Dealers'],
  ['other', 'OR', 'OtherRept', 'Other reportables'],
  ['nonreportable', 'NR', 'NonRept', 'Non-reportables'],
];
const equityHeaders = ['Date', 'OI', 'OI_Chg', ...equityGroups.flatMap(([, side, label], index) => [
  side + '_Long', side + '_Short', label + '_Net', label + '_Chg', label + '_COT_Index',
  ...(index < 2 ? [label + '_Z_1yr', label + '_Z_3yr'] : []),
]), 'Code', 'Market'];

function equityHistory(symbol) {
  const { rows, rawByDate } = reports[symbol];
  const series = equityGroups.map(([id]) => rows.map(row => net(row.participants[id])));
  return rows.map((row, i) => {
    const previous = rows[i - 1];
    const consecutive = previous && (Date.parse(row.date) - Date.parse(previous.date)) / days <= 10;
    return [excelDate(row.date), row.openInterest, diff(row.openInterest, consecutive ? previous.openInterest : null),
      ...equityGroups.flatMap(([id], group) => {
        const current = row.participants[id];
        const oneYear = score(series[group], i, 52);
        const stats = [current.long, current.short, net(current), diff(net(current), consecutive ? net(previous.participants[id]) : null), rounded(oneYear.index, 1)];
        if (group < 2) stats.push(rounded(oneYear.z, 2), rounded(score(series[group], i, 156).z, 2));
        return stats;
      }),
      marketCodes[symbol], rawByDate.get(row.date).market_and_exchange_names,
    ];
  });
}

const oilHeaders = [
  'Date', 'Open_Interest', 'OI_Change', 'PM_Long', 'PM_Short', 'PM_Net', 'PM_Net_Change',
  'SD_Long', 'SD_Short', 'SD_Spread', 'SD_Net', 'SD_Net_Change',
  'MM_Long', 'MM_Short', 'MM_Spread', 'MM_Net', 'MM_Net_Change', 'MM_Long_Change', 'MM_Short_Change',
  'MM_COT_Index_1yr', 'MM_COT_Index_3yr', 'MM_ZScore_1yr', 'MM_ZScore_3yr', 'MM_PctOI',
  'MM_Pct_1yr', 'MM_Pct_3yr', 'MM_Pct_5yr', 'MM_Extreme',
  'OR_Long', 'OR_Short', 'OR_Net', 'NR_Long', 'NR_Short', 'NR_Net',
  'Top4_Long_Gross', 'Top4_Short_Gross', 'Top4_Long_Net', 'Top4_Short_Net',
  'Top8_Long_Gross', 'Top8_Short_Gross', 'Top8_Long_Net', 'Top8_Short_Net',
];

function oilHistory() {
  const { rawByDate } = reports.CL;
  const rows = reports.CL.rows.filter(row => row.date >= '2011-01-01');
  const series = rows.map(row => net(row.participants.managed));
  return rows.map((row, i) => {
    const previous = rows[i - 1];
    const { producer, swap, managed, other, nonreportable } = row.participants;
    const [short, long, full] = [52, 156, 260].map(length => score(series, i, length));
    const upper = (short.rank >= 90 && long.rank >= 75) || short.z >= 2;
    const lower = (short.rank != null && long.rank != null && short.rank <= 10 && long.rank <= 25) || short.z <= -2;
    const extreme = upper ? 'CROWDED LONG' : lower ? 'CROWDED SHORT' : 'NEUTRAL';
    const raw = rawByDate.get(row.date);
    const concentration = [4, 8].flatMap(n => [
      'conc_gross_le_' + n + '_tdr_long', 'conc_gross_le_' + n + '_tdr_short',
      'conc_net_le_' + n + '_tdr_long_all', 'conc_net_le_' + n + '_tdr_short_all',
    ].map(key => rawNumber(raw, key, false)));
    return [excelDate(row.date), row.openInterest, diff(row.openInterest, previous?.openInterest),
      producer.long, producer.short, net(producer), diff(net(producer), previous && net(previous.participants.producer)),
      swap.long, swap.short, swap.spreading, net(swap), diff(net(swap), previous && net(previous.participants.swap)),
      managed.long, managed.short, managed.spreading, net(managed), diff(net(managed), previous && net(previous.participants.managed)),
      diff(managed.long, previous?.participants.managed.long), diff(managed.short, previous?.participants.managed.short),
      short.index, long.index, rounded(short.z, 2), rounded(long.z, 2), 100 * net(managed) / row.openInterest,
      short.rank, long.rank, full.rank, extreme, other.long, other.short, net(other),
      nonreportable.long, nonreportable.short, net(nonreportable), ...concentration];
  });
}

function addSheet(workbook, name, headers, rows, { widths = {}, dateColumn = false, notes = false } = {}) {
  const sheet = workbook.worksheets.add(name);
  const full = sheet.getRangeByIndexes(0, 0, rows.length + 1, headers.length);
  assert(rows.every(row => row.length === headers.length), 'Unexpected column count in ' + name);
  full.values = [headers, ...rows];
  full.format.font = { name: 'Calibri', size: 10 };
  const header = sheet.getRangeByIndexes(0, 0, 1, headers.length);
  header.format.fill = '#1F4E79';
  header.format.font = { name: 'Calibri', size: 10, color: '#FFFFFF', bold: true };
  header.format.rowHeight = 23;
  sheet.freezePanes.freezeRows(1);
  for (const [i, key] of headers.entries()) {
    sheet.getRangeByIndexes(0, i, 1, 1).format.columnWidth = widths[key] ?? Math.max(13, Math.min(28, key.length + 4));
    if (!rows.length) continue;
    const detail = sheet.getRangeByIndexes(1, i, rows.length, 1);
    if (i === 0 && dateColumn) detail.format.numberFormat = 'yyyy-mm-dd';
    else if (/COT_Index|Pct|_Gross|_Z|^(Top4|Top8)/.test(key)) detail.format.numberFormat = '0.00';
    else if (dateColumn) detail.format.numberFormat = '#,##0';
    if (notes && i > 0) detail.format.wrapText = true;
  }
  if (notes && rows.length) sheet.getRangeByIndexes(1, 0, rows.length, headers.length).format.rowHeight = 33;
  return sheet;
}

const equity = Workbook.create();
const eRows = Object.fromEntries(['ES', 'NQ'].map(symbol => [symbol, equityHistory(symbol)]));
const dashboard = [
  ['Report date', excelDate(snapshotDate), excelDate(snapshotDate)],
  ['CFTC contract code', marketCodes.ES, marketCodes.NQ],
  ['Market', packet.markets.ES.name, packet.markets.NQ.name],
  ['Open interest (contracts)', packet.markets.ES.openInterest.value, packet.markets.NQ.openInterest.value],
  ['OI change (previous report)', packet.markets.ES.openInterest.change, packet.markets.NQ.openInterest.change],
  ['Missing weeks (gaps > 10 days)', ...['ES', 'NQ'].map(s => reports[s].rows.filter((row, i, rows) =>
    i > 0 && Date.parse(row.date) - Date.parse(rows[i - 1].date) > 10 * days).length)],
];
for (const [, , stem, label] of equityGroups) {
  for (const [suffix, description] of [['Net', 'net contracts'], ['Chg', 'net change'], ['COT_Index', '52-report COT Index'],
    ['Z_1yr', 'Z-score (52 reports)'], ['Z_3yr', 'Z-score (156 reports)']]) {
    const index = equityHeaders.indexOf(stem + '_' + suffix);
    if (index !== -1) dashboard.push([label + ' - ' + description, eRows.ES.at(-1)[index], eRows.NQ.at(-1)[index]]);
  }
}
const overview = addSheet(equity, 'Dashboard', ['Metric', 'ES', 'NQ'], dashboard, { widths: { Metric: 44, ES: 27, NQ: 27 } });
overview.getRange('B2:C2').format.numberFormat = 'yyyy-mm-dd';
for (const [i, [label]] of dashboard.entries()) {
  if (i < 3) continue;
  const format = label.includes('Z-score') ? '0.00' : label.includes('COT Index') ? '0.0' : '#,##0';
  overview.getRangeByIndexes(i + 1, 1, 1, 2).format.numberFormat = format;
}
for (const symbol of ['ES', 'NQ']) {
  const options = { dateColumn: true, widths: { Market: 51 } };
  addSheet(equity, symbol + '_Recent', equityHeaders, eRows[symbol].slice(-52).reverse(), options);
  addSheet(equity, symbol + '_Full', equityHeaders, eRows[symbol], options);
}
addSheet(equity, 'Instructions', ['Topic', 'Details'], [
  ['CFTC positions dated', snapshotDate],
  ['Report release', releaseDate],
  ['Scope', 'Futures only. ES and NQ are consolidated into their respective equivalent-contract units.'],
  ['Recent sheets', 'Latest 52 reports, newest first. The Full sheets are oldest first.'],
  ['COT Index', 'Net-position min–max score using the latest 52 reports, including the row being scored.'],
  ['Z-scores', 'Rolling sample standard deviation over the latest 52 or 156 reports, including the row being scored.'],
  ['SessionPath ranks', 'SessionPath compares net/OI with earlier reports using percentile ranks. The workbook COT Index uses its own min–max scale.'],
  ['CFTC source', sourceURL('ES')],
  ['Release calendar', sourceURLCalendar],
], { widths: { Topic: 27, Details: 88 }, notes: true });

const oil = Workbook.create();
const clRows = oilHistory();
addSheet(oil, 'Instructions', ['Topic', 'Explanation'], [
  ['Report dates', 'CFTC positions dated ' + snapshotDate + ', released ' + releaseDate + '. History begins in 2011.'],
  ['COT_Data', 'WTI physical futures only, all maturities, CFTC market 067651. Each contract represents 1,000 barrels.'],
  ['Last_26_Weeks', 'All reports in the latest 26 calendar weeks, in chronological order.'],
  ['Extreme_Readings', 'Weeks flagged by the workbook’s managed-money crowding calculation.'],
  ['COT Index and Z-score', 'Rolling min–max and sample Z-score of net contracts, including the row being scored.'],
  ['Percentile rank', 'Share of net positions at or below the row within its rolling 52, 156 or 260 reports.'],
  ['Extreme flag', 'High ranks at 90 / 75 or a 52-report Z-score at least +2 flag crowded longs. Low ranks at 10 / 25 or a Z-score at most −2 flag crowded shorts.'],
  ['SessionPath ranks', 'The website ranks net position relative to open interest using earlier reports as its comparison period.'],
  ['CFTC source', sourceURL('CL')],
  ['Release calendar', sourceURLCalendar],
], { widths: { Topic: 27, Explanation: 93 }, notes: true });
const options = { dateColumn: true, widths: { MM_Extreme: 21 } };
addSheet(oil, 'COT_Data', oilHeaders, clRows, options);
addSheet(oil, 'Last_26_Weeks', oilHeaders, clRows.filter(row => row[0] > excelDate(snapshotDate) - 26 * 7), options);
addSheet(oil, 'Extreme_Readings', oilHeaders, clRows.filter(row => row[27] !== 'NEUTRAL'), options);

await mkdir(outputDir, { recursive: true });
const workbooks = [[equity, 'ES_NQ_COT.xlsx'], [oil, 'WTI_COT_Historical.xlsx']];
const staging = await mkdtemp(join(tmpdir(), 'sessionpath-cot-'));
try {
  for (const [workbook, file] of workbooks) {
    const output = await SpreadsheetFile.exportXlsx(workbook);
    await output.save(resolve(staging, file));
  }
  for (const [, file] of workbooks) await copyFile(resolve(staging, file), resolve(outputDir, file));
} finally {
  for (const [, file] of workbooks) {
    await rm(resolve(staging, file), { force: true });
    await rm(resolve(staging, file + '.inspect.ndjson'), { force: true });
  }
  await rmdir(staging);
}
const json = value => JSON.stringify(value) + '\n';
await writeFile(snapshotPath, json(packet), 'utf8');
await writeFile(legacyEsPath, json({ ...packet, markets: { ES: packet.markets.ES }, relative: { available: false } }), 'utf8');
console.log(Object.fromEntries(Object.entries(reports).map(([symbol, { rows }]) => [symbol, [rows.length, rows.at(-1).date]])));
