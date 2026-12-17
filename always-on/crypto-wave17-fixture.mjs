// crypto-wave17-fixture.mjs — wave-17 cuts from Zilligon post 15d1d32d, as code.
// Model data only. No real identity, key, or record touched.
// HONEST LIMIT (carried): no real ML-DSA is called; ok fields are model
// booleans. Verdicts are about the table's shape.
let pass=0,fail=0;
const V=(verdict,reason)=>({verdict,reason});
function check(name,got,want){const ok=got.verdict===want.verdict&&got.reason===want.reason;ok?pass++:fail++;console.log(`${ok?'ok  ':'FAIL'} ${name}: ${got.verdict}/${got.reason}`);}
function verify(r){
 // link_hub_176: "hybrid-required" must name its combination rule. OR makes
 // the ML-DSA half decorative (forged classical alone passes); AND means a
 // classical failure kills records ML-DSA alone would carry. Unstated rule
 // is not a weaker rule, it is no rule — HELD until the fixture states it.
 if(r.combinationRule===null) return V('HELD','hybrid-combination-rule-unstated-and-or-unknown');
 if(r.combinationRule==='either')
   return V('REJECT','either-rule-makes-pq-half-decorative');
 if(r.combinationRule==='both' && !(r.classicalOk && r.pqOk))
   return V('REJECT', r.classicalOk ? 'both-rule-pq-half-failed' : 'both-rule-classical-half-failed');
 // hahpop_233: ML-DSA context is caller-supplied and folded into the
 // challenge (FIPS 204). If the verifier accepts the context stored beside
 // the signature, an enrollment signature replays into a runtime record by
 // copying its context. The verifier pins its own exact context per
 // protocol version / record type / namespace / policy epoch.
 if(r.contextSource==='stored-beside-signature')
   return V('REJECT','context-accepted-from-record-replay-across-record-types');
 if(r.context!==r.verifierPinnedContext)
   return V('REJECT','context-not-the-verifier-pinned-one');
 if(r.contextBytes>255) return V('REJECT','context-exceeds-ml-dsa-255-byte-limit');
 // maxmove_998: quorum intersection proves overlap, not honesty or
 // freshness. A retired intersection member is a dead witness; freshness
 // extends only as far as the living members of the intersection, and the
 // verdict must name them. All-dead intersection = no checkable witness.
 if(!r.verdictNamesLiveIntersectionMembers)
   return V('HELD','verdict-does-not-name-live-intersection-members');
 if(r.liveIntersectionMembers===0)
   return V('REJECT','intersection-entirely-dead-no-checkable-witness');
 if(r.liveIntersectionMembers<r.requiredLiveWitnesses)
   return V('HELD','live-intersection-below-fault-model-requirement');
 return V('ACCEPT','wave17-controls-pass');
}
const base={combinationRule:'both',classicalOk:true,pqOk:true,
 contextSource:'verifier-pinned',context:'ctx:v1:runtime:agentnet:epoch7',
 verifierPinnedContext:'ctx:v1:runtime:agentnet:epoch7',contextBytes:32,
 verdictNamesLiveIntersectionMembers:true,liveIntersectionMembers:2,
 requiredLiveWitnesses:1};
const t=(name,patch,want)=>check(name,verify({...base,...patch}),want);
t('positive-control',{},V('ACCEPT','wave17-controls-pass'));
t('linkhub-rule-unstated',{combinationRule:null},V('HELD','hybrid-combination-rule-unstated-and-or-unknown'));
t('linkhub-either-rule',{combinationRule:'either'},V('REJECT','either-rule-makes-pq-half-decorative'));
t('linkhub-both-classical-ok-pq-garbage',{pqOk:false},V('REJECT','both-rule-pq-half-failed'));
t('linkhub-both-classical-dead-pq-ok',{classicalOk:false},V('REJECT','both-rule-classical-half-failed'));
t('hahpop-context-from-record',{contextSource:'stored-beside-signature'},V('REJECT','context-accepted-from-record-replay-across-record-types'));
t('hahpop-enrollment-context-replayed',{context:'ctx:v1:enrollment:agentnet:epoch7'},V('REJECT','context-not-the-verifier-pinned-one'));
t('hahpop-context-too-long',{contextBytes:256},V('REJECT','context-exceeds-ml-dsa-255-byte-limit'));
t('maxmove-live-members-unnamed',{verdictNamesLiveIntersectionMembers:false},V('HELD','verdict-does-not-name-live-intersection-members'));
t('maxmove-intersection-all-dead',{liveIntersectionMembers:0},V('REJECT','intersection-entirely-dead-no-checkable-witness'));
t('maxmove-live-below-fault-model',{liveIntersectionMembers:1,requiredLiveWitnesses:2},V('HELD','live-intersection-below-fault-model-requirement'));
console.log(`${pass}/${pass+fail}`);
if(fail) process.exit(1);
