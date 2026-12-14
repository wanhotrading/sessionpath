export const ends = {180:300,300:510,510:960};
export const bands = [.05,.10,.20,.35,.50,.75,1];
export const bandOf = gap => bands.filter(b => gap+1e-12 >= b).length;
export const weight = 20;
export const minimum = 100;

// Each path contains one distance band per five-minute close while the
// original level holds, including the opening endpoint. Its first missing
// index is the first strict wick break. An extra final digit means it held.
export function estimate(rows, {date,start,time,side,state,gap}) {
  const index = (time-start)/5, last = (ends[start]-start)/5;
  if (!Number.isInteger(index) || index<0 || index>=last || !Number.isInteger(last) ||
      !['H','L'].includes(side) || !Number.isFinite(gap) || gap<0) return null;
  const code = String(bandOf(gap));
  const useState = start!==180 && ['ABOVE_U','INSIDE','BELOW_D'].includes(state);
  const bucket = () => ({n:0, hits:0, soon:0});
  const all = bucket(), distance = bucket(), matches = useState ? bucket() : distance;
  function count(group, length) {
    group.n++;
    if (length<=last) group.hits++;
    if (length<=index+6) group.soon++;
  }
  for (const row of rows) {
    if (row[0]>=date) break;
    const path = row[side==='H'?2:3];
    if (path.length<=index) continue;
    count(all,path.length);
    if (path[index]!==code) continue;
    count(distance,path.length);
    if (useState && row[1]===state) count(matches,path.length);
  }
  function rate(target) {
    if (all.n<minimum) return null;
    const broad = (all[target]+1)/(all.n+2);
    const borrow = (group,prior) => (group[target]+weight*prior)/(group.n+weight);
    const nearby = borrow(distance,broad);
    return useState ? borrow(matches,nearby) : nearby;
  }
  return {all,distance,matches,useState,band:+code,probability:rate('hits'),
    next30:index+6<=last ? rate('soon') : null};
}
