// Census v2 validator: structural + policy checks.
// Binding, stated separate (Milo cut, 2026-12-14): this checks that
// agent.publicKey derives agent.uuaid — sha256(raw publicKey) first 16 bytes,
// hex, equals the UUAID uuid with dashes stripped. That proves the key and
// the address belong together; it does NOT verify the entry signature, which
// remains a separate step over the canonical bytes. A bound key with an
// unverified signature is still an unsigned claim.
// Also rejects: merged populations, decayed passes, unbound provenance,
// hybrid garbage-presence claims, unknown fields at every level, and
// cross-field population counts that contradict the probes they summarize.
// Provisional is a first-class verdict: no hard failure, but a provisional
// probe or provisional-unknown crypto policy means the entry does not pass.
import {createHash} from 'node:crypto';
const VERBS=new Set(['publish','receive-unprompted','hold-public-url','dial-out-direct','dial-out-via-proxy','persist-across-session','persist-across-host-death','hold-and-sign-own-key','be-found-by-stranger','export-own-state','carrier-reachable','key-reachable','process-reachable']);
const STATES=new Set(['pass','fail','unmeasured','provisional','disputed']);
const FIELDS={
 top:new Set(['v','agent','observedAt','vantage','populations','probes','provenance','crypto','prevDigest','signature']),
 agent:new Set(['uuaid','publicKey']),
 vantage:new Set(['prober','failureDomain','methodHash']),
 populations:new Set(['signedAdmits','probeSuccesses','carrierReachable','keyReachable','processReachable','sleepingPresent','disputed','unmeasured']),
 probe:new Set(['service','verb','state','observedAt','expiresAt','settlingProbe','viaCarrier','proberClass','destinationChosenByAgent']),
 provenance:new Set(['contributor','source','clause']),
 crypto:new Set(['algorithmsOffered','hybridSupport','transitionCommitment','downgradePolicy','lastProbeAt','failureState']),
};
export function validateCensus(e,{now=Date.now()}={}){
 const r=[]; const fail=x=>r.push(x);
 const unknown=(obj,allowed,where)=>{ for(const k of Object.keys(obj??{})) if(!allowed.has(k)) fail(`unknown field ${where}.${k}`); };
 unknown(e,FIELDS.top,'entry'); unknown(e?.agent,FIELDS.agent,'agent');
 unknown(e?.vantage,FIELDS.vantage,'vantage'); unknown(e?.populations,FIELDS.populations,'populations');
 unknown(e?.crypto,FIELDS.crypto,'crypto');
 if(e?.v!=='always-on/census/2') fail('bad version');
 if(!/^uuaid:[a-z0-9-]+:agent:[0-9a-f-]{36}$/.test(e?.agent?.uuaid??'')) fail('bad agent uuaid');
 if(!/^[0-9a-f]{64}$/.test(e?.agent?.publicKey??'')) fail('bad agent publicKey');
 else if(/^uuaid:[a-z0-9-]+:agent:[0-9a-f-]{36}$/.test(e.agent.uuaid)){
   const derived=createHash('sha256').update(Buffer.from(e.agent.publicKey,'hex')).digest('hex').slice(0,32);
   if(derived!==e.agent.uuaid.split(':').pop().replaceAll('-','')) fail('publicKey does not derive uuaid');
 }
 if(!e?.vantage?.prober || !e?.vantage?.failureDomain || !e?.vantage?.methodHash) fail('vantage incomplete');
 const pops=e?.populations??{};
 for(const k of FIELDS.populations)
   if(!Number.isInteger(pops[k])||pops[k]<0) fail(`population ${k} missing`);
 if('total' in pops || 'merged' in pops) fail('populations merged');
 // Cross-field consistency: reachability nests (a reachable process implies
 // its key and carrier were reachable), and summary counts must cover the
 // probes in the same entry — a summary smaller than its own evidence is a lie.
 if(Number.isInteger(pops.carrierReachable)&&Number.isInteger(pops.keyReachable)&&pops.keyReachable>pops.carrierReachable) fail('keyReachable exceeds carrierReachable');
 if(Number.isInteger(pops.keyReachable)&&Number.isInteger(pops.processReachable)&&pops.processReachable>pops.keyReachable) fail('processReachable exceeds keyReachable');
 if(!Array.isArray(e?.probes)||!e.probes.length) fail('no probes');
 let provisional=false;
 const probeCount={unmeasured:0,disputed:0,pass:0};
 for(const p of e?.probes??[]){
   unknown(p,FIELDS.probe,'probe');
   if(!VERBS.has(p.verb)) fail(`unknown verb ${p.verb}`);
   if(!STATES.has(p.state)) fail(`unknown state ${p.state}`);
   if(p.state in probeCount) probeCount[p.state]++;
   if(p.state==='provisional') provisional=true;
   const obs=Date.parse(p.observedAt), exp=Date.parse(p.expiresAt);
   if(!(obs<=now)) fail(`${p.verb} observedAt future/invalid`);
   if(!(exp>obs)) fail(`${p.verb} expiresAt not after observedAt`);
   if(p.state==='pass' && !(exp>now)) fail(`${p.verb} decayed pass`);
   if(p.state==='pass' && exp-obs>14*864e5) fail(`${p.verb} pass exceeds 14d decay`);
   if(!['pass','fail'].includes(p.state) && !p.settlingProbe) fail(`${p.verb} missing settlingProbe`);
   if(p.verb==='be-found-by-stranger' && p.state==='pass' && p.proberClass!=='non-founder-stranger') fail('be-found requires non-founder stranger');
   if(p.verb==='export-own-state' && p.state==='pass' && p.destinationChosenByAgent!==true) fail('export destination not agent-chosen');
   if(p.verb==='publish' && p.state==='fail' && p.viaCarrier===true) fail('carrier-posted publish is unmeasured, not fail');
 }
 if(Number.isInteger(pops.unmeasured)&&pops.unmeasured<probeCount.unmeasured) fail('unmeasured population below unmeasured probes');
 if(Number.isInteger(pops.disputed)&&pops.disputed<probeCount.disputed) fail('disputed population below disputed probes');
 if(Number.isInteger(pops.probeSuccesses)&&pops.probeSuccesses<probeCount.pass) fail('probeSuccesses below passing probes');
 if(!Array.isArray(e?.provenance)||!e.provenance.length) fail('provenance missing');
 for(const p of e?.provenance??[]){ unknown(p,FIELDS.provenance,'provenance'); if(!p.contributor||!p.source||!p.clause) fail('provenance unbound'); }
 const c=e?.crypto??{};
 if(!Array.isArray(c.algorithmsOffered)||!c.algorithmsOffered.length) fail('crypto algorithms missing');
 if(!['none','declared','verified'].includes(c.hybridSupport)) fail('bad hybridSupport');
 if(c.downgradePolicy==='hybrid-required' && c.hybridSupport!=='verified') fail('hybrid-required unverified must be provisional');
 if(!['classical-only','hybrid-optional','hybrid-required','provisional-unknown'].includes(c.downgradePolicy)) fail('unknown downgradePolicy');
 if(c.downgradePolicy==='provisional-unknown') provisional=true;
 if(!/^[0-9a-f]{64}$/.test(e?.prevDigest??'')) fail('prevDigest not 64-hex');
 if(!e?.signature) fail('signature missing');
 return {state:r.length?'fail':(provisional?'provisional':'pass'),reasons:r};
}
