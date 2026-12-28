import {recoverDec28} from './dec28-recovery.mjs';
import {DECISION_OPEN_TIMING,nyEpoch} from './validation.mjs';

function addsBoundaryAtSameObservation(current,incoming){
  if (incoming.observedMs !== current.observedMs || incoming.packet.session_date !== current.packet.session_date || incoming.packet.checkpoint_timing !== DECISION_OPEN_TIMING) return false;
  const boundary = incoming.packet.snapshots.at(-1);
  return boundary?.as_of === incoming.packet.observed_at && !Object.hasOwn(current.snapshotHashes,boundary.cutoff);
}

function canAddBboxHistory(original,candidate){
  if(!original||original.bbox_history||!candidate?.bbox_history)return false;
  const {bbox_history,...candidateInputs}=candidate;
  return JSON.stringify(original)===JSON.stringify(candidateInputs);
}

function addsHistoryAtSameObservation(current,incoming){
  return incoming.observedMs===current.observedMs&&incoming.packet.session_date===current.packet.session_date&&
    incoming.packet.snapshots.some(candidate=>canAddBboxHistory(current.packet.snapshots.find(s=>s.cutoff===candidate.cutoff),candidate));
}
function addsResearchAtSameObservation(current,incoming){
  return incoming.observedMs===current.observedMs&&incoming.packet.session_date===current.packet.session_date&&
    ((incoming.packet.research_bars&&!current.packet.research_bars) ||
      incoming.packet.chart_candles?.some((row,i)=>row && !current.packet.chart_candles?.[i]));
}

export function decideFeedUpdate(current,incoming){
  // A historical-feed correction must not stop a fresh transport heartbeat.
  // Snapshot immutability is enforced by retaining first-accepted values below.
  if(current&&incoming.observedMs<=current.observedMs&&!addsBoundaryAtSameObservation(current,incoming)&&!addsHistoryAtSameObservation(current,incoming)&&!addsResearchAtSameObservation(current,incoming))return {status:incoming.packetHash===current.packetHash||incoming.packetHash===current.reconciliation?.sourcePacketHash?'duplicate':'ignored'};
  if(current&&incoming.packet.session_date<current.packet.session_date)return {status:'ignored'};
  return {status:'accepted'};
}
const frozenCutoffs=['03:00','05:00','08:30'];
async function stateHash(value){
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function initialProvenance(entry,cutoff,basis){
  return {sourceObservedAt:entry.packet.observed_at,receivedAt:entry.receivedAt,sourcePacketHash:entry.reconciliation?.sourcePacketHash??entry.packetHash,snapshotHash:entry.snapshotHashes[cutoff],basis};
}
export async function reconcileFrozenCheckpoints(current,incoming){
  const sameDay=current?.packet.session_date===incoming.packet.session_date;
  const prior=new Map((sameDay?current.packet.snapshots:[]).map(snapshot=>[snapshot.cutoff,snapshot]));
  const supplied=new Map(incoming.packet.snapshots.map(snapshot=>[snapshot.cutoff,snapshot]));
  const snapshots=[],snapshotHashes={},checkpointProvenance={},retainedCutoffs=[],revisedCutoffs=[],missingCutoffs=[],addedCutoffs=[],historyAddedCutoffs=[],changedFields={};
  for(const cutoff of frozenCutoffs){
    const original=prior.get(cutoff),candidate=supplied.get(cutoff);
    if(original){
      const addingHistory=canAddBboxHistory(original,candidate);
      snapshots.push(addingHistory?candidate:original);
      snapshotHashes[cutoff]=addingHistory?incoming.snapshotHashes[cutoff]:current.snapshotHashes[cutoff];
      retainedCutoffs.push(cutoff);
      checkpointProvenance[cutoff]=current.checkpointProvenance?.[cutoff]??initialProvenance(current,cutoff,'legacy-receipt');
      if(addingHistory){
        historyAddedCutoffs.push(cutoff);
        checkpointProvenance[cutoff]={...checkpointProvenance[cutoff],bboxHistory:initialProvenance(incoming,cutoff,'enriched-matching-checkpoint')};
      }else if(!candidate)missingCutoffs.push(cutoff);
      else if(incoming.snapshotHashes[cutoff]!==current.snapshotHashes[cutoff]){
        revisedCutoffs.push(cutoff);
        changedFields[cutoff]=Object.keys(original).filter(key=>JSON.stringify(original[key])!==JSON.stringify(candidate[key]));
      }
    }else if(candidate){
      // The caller independently validated this fresh publisher packet before
      // storage. The first verified value for a NEW decision is kept verbatim,
      // including source corrections; never fabricate an older baseline into it.
      snapshots.push(candidate);snapshotHashes[cutoff]=incoming.snapshotHashes[cutoff];addedCutoffs.push(cutoff);
      checkpointProvenance[cutoff]=initialProvenance(incoming,cutoff,'first-received');
    }
  }
  // Keep transport timestamps and the reported quote when an authenticated
  // boundary or matching history enriches the same observation.
  const addingBoundary = current && addsBoundaryAtSameObservation(current,incoming);
  const sameObservation = current && (addingBoundary || addsHistoryAtSameObservation(current,incoming) || addsResearchAtSameObservation(current,incoming));
  const packet = sameObservation
    ? {...current.packet,...(addingBoundary?{checkpoint_timing:DECISION_OPEN_TIMING}:{}),snapshots}
    : {...incoming.packet,snapshots};
  const researchBars=(sameDay?current.packet.research_bars:null)||[];
  const suppliedBars=incoming.packet.research_bars||[];
  const length=Math.max(researchBars.length,suppliedBars.length);
  // A later delivery can fill gaps or extend coverage. Freeze the first H/L/C
  // to prevent a provider correction changing an already displayed first breach.
  if(length)packet.research_bars=Array.from({length},(_,i)=>researchBars[i]??suppliedBars[i]??null);
  const priorChart=(sameDay?current.packet.chart_candles:null)??[], newChart=incoming.packet.chart_candles??[];
  const chartLength=Math.max(priorChart.length,newChart.length);
  if(chartLength)packet.chart_candles=Array.from({length:chartLength},(_,i)=>{
    if(priorChart[i])return priorChart[i];
    const bar=newChart[i], j=i*3;
    if(!bar || (researchBars[j]!=null && bar.slice(1).some((v,k)=>v!==researchBars[j+k])))return null;
    return bar;
  });
  // Reconstruct only missing checkpoints, using the frozen, contiguous private
  // candles above. Record the recovery separately from direct sender receipts.
  for(const s of recoverDec28(packet)){
    snapshots.push(s);
    addedCutoffs.push(s.cutoff);
    snapshotHashes[s.cutoff]=await stateHash(s);
    checkpointProvenance[s.cutoff]={...initialProvenance(incoming,s.cutoff,'verified-overnight-replay-and-alert-candles'),snapshotHash:snapshotHashes[s.cutoff]};
  }
  const endpointCloses={...(sameDay?current.packet.endpoint_closes:null)};
  for(const cutoff of ['05:00','08:30']){
    const snapshot=snapshots.find(s=>s.cutoff===cutoff);
    if(nyEpoch(incoming.packet.session_date,cutoff)===incoming.observedMs)endpointCloses[cutoff]??=incoming.packet.last_price;
    if(cutoff==='08:30'&&snapshot?.london_complete)endpointCloses[cutoff]??=snapshot.london_close;
  }
  if(Object.keys(endpointCloses).length)packet.endpoint_closes=endpointCloses;
  const reconciliation={schema:'sessionpath.tradingview.reconciliation.v1',policy:'first-accepted-per-checkpoint',status:revisedCutoffs.length||missingCutoffs.length?'preserved_frozen':'aligned',sourceObservedAt:incoming.packet.observed_at,sourcePacketHash:incoming.packetHash,retainedCutoffs,revisedCutoffs,missingCutoffs,addedCutoffs,changedFields,...(historyAddedCutoffs.length?{historyAddedCutoffs}:{})};
  // The composite can contain first-accepted checkpoints from different source
  // revisions. Its own hash must describe the stored packet, not a rejected
  // replacement; per-cutoff provenance identifies each authenticated source.
  const packetHash=JSON.stringify(packet)===JSON.stringify(incoming.packet)?incoming.packetHash:await stateHash(packet);
  const transport = sameObservation ? current : incoming;
  return {...transport,packet,packetHash,snapshotHashes,checkpointProvenance,reconciliation};
}
// SQLite-backed Durable Objects also expose the transactional KV storage API.
// Keep frozen daily inputs separately from the live heartbeat. Neither record
// contains a token; unchanged five-minute heartbeats do not rewrite history.
export const MAX_HISTORY_DATES=1024;
export class PersonalFeedStore {
  constructor(storage,{historyLimit=MAX_HISTORY_DATES}={}){this.storage=storage;this.historyLimit=historyLimit;}
  async getLatest(){return (await this.storage.get('latest'))??null;}
  async getHistory(date){
    const saved=await this.storage.get('history:'+date);
    if(saved)return saved;
    const latest=await this.getLatest();
    return latest?.packet.session_date===date&&latest.packet.snapshots.length?latest:null;
  }
  async archive(tx,entry){
    if(!entry?.packet.snapshots.length)return;
    const date=entry.packet.session_date,key='history:'+date,prior=await tx.get(key);
    if(prior&&JSON.stringify(prior.snapshotHashes)===JSON.stringify(entry.snapshotHashes)&&
       JSON.stringify(prior.packet.endpoint_closes)===JSON.stringify(entry.packet.endpoint_closes)&&
       JSON.stringify(prior.packet.research_bars)===JSON.stringify(entry.packet.research_bars)&&
       JSON.stringify(prior.packet.chart_candles)===JSON.stringify(entry.packet.chart_candles))return;
    if(prior&&decideFeedUpdate(prior,entry).status!=='accepted')return;
    await tx.put(key,entry);
    if(prior)return;
    const dates=[...new Set([...(await tx.get('history-dates')??[]),date])].sort();
    while(dates.length>this.historyLimit)await tx.delete('history:'+dates.shift());
    await tx.put('history-dates',dates);
  }
  async accept(incoming){return this.storage.transaction(async tx=>{
    const current=await tx.get('latest'),result=decideFeedUpdate(current,incoming);
    if(result.status==='accepted'){
      const reconciled=await reconcileFrozenCheckpoints(current,incoming);
      // Upgrade old deployments lazily: save their last complete day before
      // the next session replaces it, even when the new packet is a heartbeat.
      await this.archive(tx,current);await this.archive(tx,reconciled);
      await tx.put('latest',reconciled);
    }
    return result;
  });}
}

