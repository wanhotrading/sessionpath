import {boxAt, clock, plus} from './continuation.mjs';

const instruments = {
  CL:/\b(?:cl(?:1!)?|crude(?: oil)?|wti)\b/i, NQ:/\b(?:nq(?:1!)?|nasdaq(?:[\s-]*100)?)\b/i,
  ES:/\b(?:es(?:1!)?|s\s*&\s*p(?:\s*500)?)\b/i, GC:/\b(?:gc(?:1!)?|gold)\b/i
};
const upperWords = /\b(?:upper|upside|above|bull(?:ish)?|high side|top side|up(?:per)? side|up|u)\b/i;
const lowerWords = /\b(?:lower|downside|below|bear(?:ish)?|low side|bottom side|down side|down|d)\b/i;
const questionWords = /chanc|probab|odds|likely|continu|further|farther|next target|how often|how many|extend|extned|expan|breakout/i;
const beyond = /^\s*(?:further\s+)?(?:beyond|past|outside)(?:\s+of)?\b/i;
const modes = {touch:/\b(?:touch(?:ed)?|hit|tag(?:ged)?|reach(?:ed)?|first (?:print|pass)|ext(?:end|ned)ed to)\b/i,
  close:/\b(?:closed? at|closed? (?:above|below|near|around)|candle closed|currently (?:trading )?at|now (?:trading )?at|trading at|(?:price is|we are|we're) at|currently sits at|current (?:price|close)|last close)\b/i};

export function readClock(text) {
  const value = text.match(/(?:\b(\d{1,2}):(\d{2})\s*(am|pm)?\b|\b(\d{1,2})\s*(am|pm)\b|(?:\bat\s+|^\s*)([0-2]\d)([0-5]\d)(?![\d-])\b)/i);
  if (!value) return null;
  let h = Number(value[1] ?? value[4] ?? value[6]);
  const m = Number(value[2] ?? value[7] ?? 0), ampm = value[3] || value[5];
  if (m > 59 || h > 23 || (ampm && (h === 0 || h > 12))) return -1;
  if (ampm) h = h%12 + (/pm/i.test(ampm) ? 12 : 0);
  return h*60+m;
}
function numericLevels(text, allowBare) {
  // Keep the actual decimal, regardless of how many digits the trader typed.
  const matches = [];
  for (const token of text.matchAll(/(?<![\w.:/-])([+-]?(?:\d+(?:\.\d+)?|\.\d+))\s*(×|x\b|times\b|percent\b|%|(?=\s|[?,!),]|$))/gi)) {
    const raw = token[1], unit = token[2].toLowerCase(), after = text.slice(token.index+token[0].length);
    const before = text.slice(0,token.index);
    if (!unit && (!allowBare || !raw.includes('.') && !/(?:target|to|from|level|rate|multiple|at|hit|reached|instead(?: of)?)\s*$/i.test(before))) continue;
    if (/^\s*(?:hours?|hrs?|minutes?|mins?|am\b|pm\b|days?)/i.test(after)) continue;
    let value = Number(raw), side = null;
    if (unit === '%' || unit === 'percent') {
      if (beyond.test(after)) value = plus(1,value/100);
      else if (/^\s*(?:of\s+)?(?:the\s+)?(?:full\s+|whole\s+|sessionpath\s+|session\s+)?box(?:\s+width)?\b/i.test(after)) value /= 100;
      else return {message:'Is that percent measured from the box edge or across the whole box? For example, 37% beyond the edge and 137% of the whole box both mean 1.37×.'};
    } else if (value < 0) { value = plus(1,Math.abs(value)); side = 'lower'; }
    else if (beyond.test(after)) value = plus(1,value);
    matches.push({value,side,relative:/\b(?:another|additional|further|plus)\s*$/i.test(before), index:token.index});
  }
  return {matches};
}
function dateIsValid(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const value = new Date(date+'T12:00:00Z');
  return Number.isFinite(+value) && value.toISOString().slice(0,10) === date;
}
export function namedMethod(text) {
  const match = String(text || '').match(/\b(own|prior)[ -]+(wide|exact)\b/i);
  return match ? 'ny'+(/own/i.test(match[1])?'Own':'Prior')+(/wide/i.test(match[2])?'Wide':'Exact') : null;
}

export function readExtensionQuestion(raw, ctx, previous=null) {
  const text = raw.toLowerCase().replace(/(\d),(\d)(?=\s*[×x%])/g,'$1.$2');
  if (/^(?:(?:cl|nq|es|gc)\s+)?(?:03(?::00)?\s*[-–]\s*05(?::00)?|05(?::00)?\s*[-–]\s*08:?30|08:?30\s*[-–]\s*16:?00)\b/.test(text)) return null;
  const deadline = text.match(/\b(?:by|until|before|through)\s+(\d{1,2}:\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm)\b|\d{4}\b)/i);
  const scenario = deadline ? text.replace(deadline[0], ' ') : text;
  const amountText = scenario.replace(/\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\s*(?:am|pm)?|\b\d{1,2}\s*(?:am|pm)\b|\bat\s+[0-2]\d[0-5]\d\b/gi, ' ');
  const amounts = numericLevels(amountText, true);
  const values = amounts.matches || [];
  const targetOnly = values.length === 1 && (/^\s*(?:and\s+)?(?:to|target|aim for)\b/.test(text) || /\b(?:target(?:ing)?(?: of)?|odds of|chances of reaching|odds to|what about reaching)\s*[+-]?\d/i.test(text) || values[0].relative);
  const explicitLevel = /(?:\d|\.)\s*(?:[×x](?!\w)|percent\b|%|times\b)/i.test(text);
  const terms = questionWords.test(text);
  const hasSide = upperWords.test(text) || lowerWords.test(text);
  const time = readClock(scenario);
  const isFollowup = Boolean(previous) && (
    /^(?:what (?:if|about)|how about|and\b|instead\b|try\b|use\b|target\b|to\b|make (?:it|that)|(?:by|until) (?:the )?(?:box|session) (?:end|close))/i.test(text) ||
    (text.length < 75 && (explicitLevel || hasSide || time !== null || deadline || /^\d+(?:\.\d+)?$|^\d{4}-\d{2}-\d{2}$|^(?:cl|nq|es|gc)$|\b(?:minutes?|mins?|first touch|current close|own wide|own exact|prior wide|prior exact)\b/.test(text)))
  );
  const isExtension = /^\s*[+-]?(?:\d+(?:\.\d+)?|\.\d+)\s*[x×]\s*[?.!]?\s*$/.test(text) ||
    (terms || (hasSide && time !== null)) && (explicitLevel || /\b\d+\.\d+\b|\b(?:rate|multiple|level|extended to|reached)\s+\d+\b/.test(text) || /further expansion|expand further|extension odds|extension chance/.test(text));
  if ((!isExtension && !isFollowup) || /\b(?:forecast code|copy (?:my|the) code|containment|define|what (?:is|does) .{0,22}(?:mean|extension\?))\b/.test(text)) return null;
  const newScenario = isExtension && !targetOnly && (explicitLevel || /\d+\.\d+/.test(text)) &&
    (time !== null && hasSide || /\b(?:first (?:hit|touch)|hit|extended to|extneded to|currently at)\b/.test(text) && !/^(?:what (?:if|about)|and\b|instead\b)/.test(text));
  const base = previous && isFollowup && !newScenario ? previous : {};
  const slots = {...base};
  const reply = message => ({slots, message});
  const marketNames = Object.entries(instruments).filter(([,pattern])=>pattern.test(text)).map(([name])=>name);
  if (marketNames.length > 1) return reply('Which one market should I count first: CL, NQ, ES or GC?');
  slots.market = marketNames[0] || slots.market || ctx.market;
  if (/\b(?:btc|bitcoin|ym|rty|mes|mnq|mcl|mgc|silver|eurusd)\b/i.test(text)) return reply('The verified SessionPath extension archive covers CL, NQ, ES and GC. Which of these should I use?');
  if (/\b(?:avr|atr|bbox|london ib|initial balance|orange box|median box)\b/i.test(text)) return reply('This study measures the full width of a frozen SessionPath mean box. Is that the box your multiple refers to?');
  if (/\b(?:utc|gmt|london time|chicago time|central time|pacific time|pst|pdt|cst|cdt)\b/i.test(text)) return reply('Please give the observation time in New York time so I can match the right candles.');
  if (/\b(?:yesterday|last (?:week|month|monday|tuesday|wednesday|thursday|friday)|tomorrow)\b|\b\d{1,2}\/\d{1,2}/i.test(text)) return reply('Please give the trading date as YYYY-MM-DD. I use only dates before that day.');
  const dated = text.match(/\b\d{4}-\d{2}-\d{2}\b/);
  slots.asOf = dated?.[0] || (/\btoday\b/.test(text) ? ctx.today : slots.asOf || ctx.date || ctx.today);
  if (!dateIsValid(slots.asOf) || slots.asOf > ctx.today) { delete slots.asOf; return reply('Please give a valid New York trading date through today as YYYY-MM-DD.'); }
  const upper = upperWords.test(text), lower = lowerWords.test(text);
  if (upper && lower) { delete slots.side; return reply('Which side of the SessionPath box should I study, upper or lower?'); }
  if (upper || lower) slots.side = upper ? 'upper' : 'lower';
  if (amounts.message) return reply(amounts.message);
  if (values.length > 2) return reply('Please give one starting multiple and one higher target multiple for this comparison.');
  if (time !== null) slots.minute = time;
  if (slots.minute == null && Number.isInteger(ctx.minute)) slots.minute = ctx.minute;
  if (values.length === 1 && isFollowup && base.level && !targetOnly && /^(?:what about|how about)\s+[+-]?\d.*(?:instead)?\??$/.test(text) && !hasSide && time === null) return reply('Do you want to change the starting level or the target? Say “start at …” or “target …”.');
  // A trader may ask for the target first, then describe where price is now.
  const targetFirst = values.length===2 && /\b(?:from|after|given|if|starting at|currently at|now at)\b/.test(amountText.slice(values[0].index+1,values[1].index));
  const ordered = targetFirst ? [values[1],values[0]] : values;
  for (const [i,item] of ordered.entries()) {
    if (item.side && slots.side && slots.side !== item.side) return reply('A negative chart coordinate is on the lower side. Which side and multiple did you intend?');
    if (item.side) slots.side = item.side;
    if (!Number.isFinite(item.value)) return reply('Please give a finite box multiple.');
    if (targetOnly || i === 1) { if (item.relative) { slots.increment=item.value; delete slots.target; } else { slots.target=item.value; delete slots.increment; } }
    else slots.level = item.value;
  }
  if (modes.close.test(text)) slots.mode = 'close';
  else if (modes.touch.test(text)) slots.mode = 'touch';
  slots.mode ||= 'touch';
  const period = text.match(/\b(\d+(?:\.\d+)?)\s*(minutes?|mins?|min|m\b|hours?|hrs?|h\b)\b/);
  if (/\b(?:by|until|to|through|at|before|into)\s+(?:the\s+)?(?:box|session|window)\s*(?:end|close)\b|\brest of (?:the )?(?:box|session|window)\b/.test(text)) slots.horizon='end';
  else if (deadline) {
    const until=readClock(deadline[1].trim());
    if (until == null || until < 0 || until % 5) return reply('Please give the deadline on a five-minute New York candle close.');
    slots.deadline=until;
    delete slots.horizon;
  }
  else if (period) slots.horizon = Number(period[1])*(/^(?:h)/.test(period[2])?60:1);
  else if (/\b(?:seconds?|secs?|tomorrow|next session|end of day)\b/.test(text)) return reply('Please use a horizon in five-minute steps within this box, or say “by the box close”.');
  slots.nyMethod = namedMethod(text) || slots.nyMethod;
  if (/\b(?:use|using|with|compare|on|the)\s+(?:the\s+)?2022[\s-]+(?:reference|archive|study)\b/.test(text)) slots.researchArchive=true;
  if (slots.horizon != null) delete slots.deadline;
  const missing = [];
  if (slots.level == null) missing.push('the starting multiple (for example 1.37×)');
  if (!slots.side) missing.push('the side (upper or lower)');
  if (slots.minute == null) missing.push('the completed candle time in New York');
  if (missing.length) return reply('I can count that. Please give '+missing.join(' and ')+'.');
  if (slots.level < 1) return reply('On this ruler 1× is the box edge. If you mean '+slots.level+' box widths beyond it, say “'+slots.level+'× beyond the edge”, or give the full multiple.');
  if (slots.minute < 0 || slots.minute >= 1440) { delete slots.minute; return reply('Please give a valid New York time, for example 10:15 or 2:15 PM.'); }
  if (slots.minute % 5) return reply('I have five-minute candles. The candle containing '+clock(slots.minute)+' ends at '+clock(5*Math.ceil(slots.minute/5))+'. Once it closes, give that time to count movement on later candles.');
  const box = boxAt(slots.minute);
  if (!box) return reply('The archive follows boxes from 03:00 through 16:00 New York. The first completed candle ends at 03:05.');
  const horizon = slots.horizon ?? (slots.deadline != null ? slots.deadline-slots.minute : 30);
  if (horizon !== 'end' && (!(horizon > 0) || horizon % 5)) return reply('Which horizon should I use in five-minute steps, or should I count through the box close?');
  if (slots.minute === box.end) return reply('The box ends at '+clock(box.end)+' NY. There are no later candles in this box to measure continuation.');
  if (horizon !== 'end' && slots.minute + horizon > box.end) return reply('There are only '+(box.end-slots.minute)+' minutes left in this box. Say “by the box close” to count that shorter horizon.');
  const target = slots.target ?? plus(slots.level, slots.increment ?? .10);
  if (target <= slots.level || !Number.isFinite(target)) return reply('The next same-side target must be greater than '+slots.level+'×. What target would you like?');
  if (ctx.archiveStart==='2016' && slots.market===ctx.market && !slots.researchArchive) return reply('Your dashboard uses the archive starting in 2016. The extension study fitted its historical boxes using the archive starting in 2022. Say “use the 2022 reference” to compare with those boxes.');
  const method = box.start !== 510 ? box.method : slots.nyMethod || (slots.market === ctx.market && ctx.nyMethod) || 'nyOwnWide';
  if (method === 'custom') return reply('The selected NY box uses custom settings. Which archived mean box should I compare: Own Wide, Own Exact, Prior Wide or Prior Exact?');
  return {slots, query:{...slots,method,target,horizon,defaultTarget:slots.target == null && slots.increment == null,
    defaultHorizon:slots.horizon == null && slots.deadline == null}};
}
