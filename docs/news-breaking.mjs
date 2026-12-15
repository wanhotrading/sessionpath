// This decides urgency only. Never use it to admit or exclude a headline.
export function breakingTopic(item) {
  const s = item.title.normalize('NFKC').replace(/\s+/g,' ').trim();
  const actual = /\bactual\b.{0,12}[+-]?\d|公布值.{0,8}\d/iu.test(s);
  if (/\?|？|\b(?:preview|recap|rumou?rs?|reportedly considering|could|may|might|plans? to|expected to|if|denies|yesterday|last week|watch live)\b|预计|預計|可能|传闻|傳聞/iu.test(s)
      || !actual && /\b(?:forecast|estimates?|consensus|expects?)\b/iu.test(s)) return '';
  const bank = s.match(/\b(?:fed|fomc|federal reserve|ecb|boj|boe|rba|rbnz|boc|snb|pboc)\b|美联储|美聯儲|欧洲央行|歐洲央行|日本央行/iu);
  if (bank && /(?:\b(?:cuts?|raises?|hikes?|holds?|lowers?|leaves?|keeps?)\b.{0,45}\b(?:rates?|bps?|basis points?)\b|rate (?:decision|actual).{0,30}\d|加息|降息|维持利率|維持利率)/iu.test(s)) {
    return 'rates-' + bank[0].toLowerCase().replace(/fomc|federal reserve|美联储|美聯儲/,'fed');
  }
  const release = s.match(/\b(?:CPI|PCE|PPI|NFP|non[\s-]?farm(?: payrolls?)?|unemployment rate|GDP|retail sales|ISM (?:services|manufacturing))\b|非农|非農/iu);
  if (release && (actual || /\d.{0,22}\b(?:vs\.?|versus)\b.{0,14}\d|公布.{0,15}\d/iu.test(s))) {
    const country = s.match(/\b(UK|Japan|China|Eurozone|Canada|Australia|Germany|France|EU|NZ)\b/i);
    return (country?.[0] || 'US').toLowerCase() + '-' + release[0].toLowerCase().replace(/non.*|非农|非農/,'nfp');
  }
  if (/\b(?:trading halted|circuit breaker triggered|emergency rate|declares war|invades|ceasefire (?:agreed|signed|collapses|takes effect)|(?:imposes?|suspends?|lifts?) .{0,38}tariffs?|(?:closes?|blocks?) (?:the )?strait of hormuz)\b|触发熔断|觸發熔斷|宣布停火|宣布加徵關稅|宣布加征关税/iu.test(s)) return 'shock';
  if (/\b(?:OPEC\+?|oil exports?|pipeline|oil production|strait of hormuz)\b.{0,64}\b(?:shut(?:s| down)?|closed|halt(?:s|ed)?|suspend(?:s|ed)?|cuts?|blocked|disrupted|agrees to)\b/iu.test(s)) return 'supply';
  if (/^(?:[^\p{L}\p{N}]{0,10})(?:breaking\b|urgent\b|突发|突發|快讯[:：]|快訊[:：])/iu.test(s)) return 'flash';
  if (item.source === 'dot' || item.analysis?.priority === 'P1' && item.source !== 'official') return item.analysis?.rule_ids?.[0] || 'major';
  if (item.source === 'official' && /(?:FOMC statement|monetary policy decision|crude oil inventories|federal funds rate)/iu.test(s)) return 'release';
  return '';
}

export function headlineKey(title) {
  return String(title).normalize('NFKC').toLowerCase().replace(/^(?:\W{0,5})(?:breaking|urgent)\b[\s:!-]*/i,'')
    .replace(/\$macro\b|https?:\/\/\S+/giu,'').replace(/[^\p{L}\p{N}.%+-]+/gu,' ').trim();
}
