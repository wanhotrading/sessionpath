const UD_EPSILON=1e-8;

export function levels75({open,upper,lower}) {
  if (![open,upper,lower].every(Number.isFinite) || upper-open<=UD_EPSILON || open-lower<=UD_EPSILON) return null;
  return {upper,lower,upper75:open+.75*(upper-open),lower75:open-.75*(open-lower)};
}

export function closeZone75(price,levels) {
  if (price>levels.upper+UD_EPSILON || price<levels.lower-UD_EPSILON) return 'X';
  if (price>=levels.upper75-UD_EPSILON) return 'U';
  if (price<=levels.lower75+UD_EPSILON) return 'D';
  return 'C';
}

export function wickSide75({high,low},levels) {
  const upper=high>=levels.upper75-UD_EPSILON, lower=low<=levels.lower75+UD_EPSILON;
  return upper && lower ? 'B' : upper ? 'U' : lower ? 'D' : '';
}

export function scanSessionBox({start,end,through,bounds,barAt}) {
  const last=Math.min(end,5*Math.floor(through/5));
  if (!Number.isFinite(last) || last<start+5) return {status:'waiting'};
  if (!barAt) return {status:'unavailable'};
  const levels=levels75(bounds);
  let touch75, zone75;
  for (let minute=start+5;minute<=last;minute+=5) {
    const bar=barAt(minute);
    if (!bar) return touch75 ? {status:'gap',touch75} : {status:'gap'};
    const upper=bar.high>bounds.upper+UD_EPSILON, lower=bar.low<bounds.lower-UD_EPSILON;
    if (levels) {
      zone75=closeZone75(bar.close,levels);
      if (!touch75) {
        const side=wickSide75(bar,levels);
        if (side) touch75={minute,side,zone:zone75,beforeBreach:!upper&&!lower};
      }
    }
    if (upper&&lower) return {status:'ambiguous',minute,...(touch75&&{touch75})};
    if (upper||lower) return {status:'breach',minute,bar,...(touch75&&{touch75})};
  }
  return {status:'unbreached',minute:last,...(touch75&&{touch75,zone75})};
}
