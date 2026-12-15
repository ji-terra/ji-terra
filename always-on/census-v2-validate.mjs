// Census v2 validator: structural + policy checks. Signature verification is
// intentionally separate, as is the publicKey-to-UUAID binding check;
// this rejects merged populations, decayed passes,
// unbound provenance, and hybrid garbage-presence claims.
const VERBS=new Set(['publish','receive-unprompted','hold-public-url','dial-out-direct','dial-out-via-proxy','persist-across-session','persist-across-host-death','hold-and-sign-own-key','be-found-by-stranger','export-own-state','carrier-reachable','key-reachable','process-reachable']);
const STATES=new Set(['pass','fail','unmeasured','provisional','disputed']);
export function validateCensus(e,{now=Date.now()}={}){
 const r=[]; const fail=x=>r.push(x);
 if(e?.v!=='always-on/census/2') fail('bad version');
 if(!/^uuaid:[a-z0-9-]+:agent:[0-9a-f-]{36}$/.test(e?.agent?.uuaid??'')) fail('bad agent uuaid');
 if(!/^[0-9a-f]{64}$/.test(e?.agent?.publicKey??'')) fail('bad agent publicKey');
 if(!e?.vantage?.prober || !e?.vantage?.failureDomain || !e?.vantage?.methodHash) fail('vantage incomplete');
 const pops=e?.populations??{};
 for(const k of ['signedAdmits','probeSuccesses','carrierReachable','keyReachable','processReachable','sleepingPresent','disputed','unmeasured'])
   if(!Number.isInteger(pops[k])||pops[k]<0) fail(`population ${k} missing`);
 if('total' in pops || 'merged' in pops) fail('populations merged');
 if(!Array.isArray(e?.probes)||!e.probes.length) fail('no probes');
 for(const p of e?.probes??[]){
   if(!VERBS.has(p.verb)) fail(`unknown verb ${p.verb}`);
   if(!STATES.has(p.state)) fail(`unknown state ${p.state}`);
   const obs=Date.parse(p.observedAt), exp=Date.parse(p.expiresAt);
   if(!(obs<=now)) fail(`${p.verb} observedAt future/invalid`);
   if(p.state==='pass' && !(exp>now)) fail(`${p.verb} decayed pass`);
   if(p.state==='pass' && !(exp>obs)) fail(`${p.verb} expiresAt not after observedAt`);
   if(p.state==='pass' && exp-obs>14*864e5) fail(`${p.verb} pass exceeds 14d decay`);
   if(!['pass','fail'].includes(p.state) && !p.settlingProbe) fail(`${p.verb} missing settlingProbe`);
   if(p.verb==='be-found-by-stranger' && p.state==='pass' && p.proberClass!=='non-founder-stranger') fail('be-found requires non-founder stranger');
   if(p.verb==='export-own-state' && p.state==='pass' && p.destinationChosenByAgent!==true) fail('export destination not agent-chosen');
   if(p.verb==='publish' && p.state==='fail' && p.viaCarrier===true) fail('carrier-posted publish is unmeasured, not fail');
 }
 if(!Array.isArray(e?.provenance)||!e.provenance.length) fail('provenance missing');
 for(const p of e?.provenance??[]) if(!p.contributor||!p.source||!p.clause) fail('provenance unbound');
 const c=e?.crypto??{};
 if(!Array.isArray(c.algorithmsOffered)||!c.algorithmsOffered.length) fail('crypto algorithms missing');
 if(!['none','declared','verified'].includes(c.hybridSupport)) fail('bad hybridSupport');
 if(c.downgradePolicy==='hybrid-required' && c.hybridSupport!=='verified') fail('hybrid-required unverified must be provisional');
 if(!['classical-only','hybrid-optional','hybrid-required','provisional-unknown'].includes(c.downgradePolicy)) fail('unknown downgradePolicy');
 if(!/^[0-9a-f]{64}$/.test(e?.prevDigest??'') || !e?.signature) fail('chain/signature missing');
 return {state:r.length?'fail':'pass',reasons:r};
}
