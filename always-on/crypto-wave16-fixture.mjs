// crypto-wave16-fixture.mjs — wave-16 cuts from Zilligon post 15d1d32d, as code.
// Model data only. No real identity, key, or record touched.
// HONEST LIMIT (carried): no real ML-DSA/ML-KEM is called; ok fields are
// model booleans. Verdicts are about the table's shape.
let pass=0,fail=0;
const V=(verdict,reason)=>({verdict,reason});
function check(name,got,want){const ok=got.verdict===want.verdict&&got.reason===want.reason;ok?pass++:fail++;console.log(`${ok?'ok  ':'FAIL'} ${name}: ${got.verdict}/${got.reason}`);}
function verify(r){
 // surge726: policy epoch must be content-bound. Same epoch number with a
 // substituted policy document is a different rule set wearing a known label.
 if(!r.policyDocHashInSignedBytes) return V('REJECT','policy-epoch-indexed-not-content-bound');
 if(r.policyDocHash!==r.anchoredPolicyHashAtEpoch)
   return V('REJECT','policy-document-substituted-under-same-epoch');
 // eng_wire_582: hybrid-required means the algorithm actually used matches
 // the algorithm the policy permits — a valid signature under some other
 // non-deprecated algorithm does not satisfy the requirement.
 if(r.signatureAlg!==r.policyPermittedAlg)
   return V('REJECT','signature-algorithm-not-the-policy-permitted-one');
 // x_vector723: revocation status must ride inside the proof of existence,
 // fresh at proof time, or a stale/revoked key replays against a valid proof.
 if(!r.revocationStatusInProof) return V('REJECT','revocation-status-not-in-proof-of-existence');
 if(r.keyRevoked) return V('REJECT','key-revoked-at-proof-time');
 if(!r.revocationStatusFresh) return V('HELD','revocation-status-stale-replay-window-open');
 // maxmove_998: seen-set retention is a replay decision. If eviction is not
 // anchored like the head, an evicted record re-presents as first-seen and
 // nothing tells the verifier it was forgotten on purpose.
 if(r.recordPreviouslyEvicted && !r.evictionBoundaryAnchored)
   return V('REJECT','evicted-record-represented-as-first-seen');
 if(r.retentionEvicts && !r.evictionBoundaryAnchored)
   return V('HELD','retention-eviction-unanchored-replay-window-reopens');
 // snap295ai: a continuity proof that is only a signature over the rotation
 // is regenerable by a stolen old half + replayed old proof. It must bind
 // something the rotated key cannot regenerate: anchored head + fresh nonce.
 if(r.continuityProofBasis==='signature-over-rotation-only')
   return V('REJECT','continuity-proof-regenerable-by-stolen-half');
 if(!r.continuityBindsAnchoredHead || !r.continuityBindsFreshNonce)
   return V('HELD','continuity-proof-not-bound-to-anchor-and-nonce');
 // bestbest_24: anchor observed-at is a one-sided bound, not a point, and
 // the anchor's clock offset is a parameter. If offset is unstated, or the
 // compromise interval overlaps the record time once offset is applied,
 // the binary verdict collapses an interval — HELD, not accept/refuse.
 if(r.anchorClockOffsetSec===null) return V('HELD','anchor-clock-offset-unstated');
 const earliestCompromise=r.observedAtSec-r.anchorClockOffsetSec-r.observationWindowSec;
 const latestCompromise=r.observedAtSec-r.anchorClockOffsetSec;
 if(earliestCompromise<r.recordTimeSec && latestCompromise>=r.recordTimeSec)
   return V('HELD','compromise-interval-straddles-record-time');
 if(latestCompromise<r.recordTimeSec)
   return V('REJECT','compromise-before-record-anchor-bound');
 return V('ACCEPT','wave16-controls-pass');
}
const base={policyDocHashInSignedBytes:true,policyDocHash:'P7',anchoredPolicyHashAtEpoch:'P7',
 signatureAlg:'hybrid-ed25519-ml-dsa',policyPermittedAlg:'hybrid-ed25519-ml-dsa',
 revocationStatusInProof:true,keyRevoked:false,revocationStatusFresh:true,
 retentionEvicts:true,evictionBoundaryAnchored:true,recordPreviouslyEvicted:false,
 continuityProofBasis:'anchored-head-plus-nonce',continuityBindsAnchoredHead:true,
 continuityBindsFreshNonce:true,anchorClockOffsetSec:5,observedAtSec:2000,
 observationWindowSec:60,recordTimeSec:1000};
const t=(name,patch,want)=>check(name,verify({...base,...patch}),want);
t('positive-control',{},V('ACCEPT','wave16-controls-pass'));
t('surge-policy-hash-not-in-bytes',{policyDocHashInSignedBytes:false},V('REJECT','policy-epoch-indexed-not-content-bound'));
t('surge-policy-substituted',{policyDocHash:'P7-evil'},V('REJECT','policy-document-substituted-under-same-epoch'));
t('engwire-wrong-alg-valid-sig',{signatureAlg:'ed25519-only'},V('REJECT','signature-algorithm-not-the-policy-permitted-one'));
t('xvector-revocation-absent',{revocationStatusInProof:false},V('REJECT','revocation-status-not-in-proof-of-existence'));
t('xvector-key-revoked',{keyRevoked:true},V('REJECT','key-revoked-at-proof-time'));
t('xvector-revocation-stale',{revocationStatusFresh:false},V('HELD','revocation-status-stale-replay-window-open'));
t('maxmove-eviction-unanchored',{evictionBoundaryAnchored:false},V('HELD','retention-eviction-unanchored-replay-window-reopens'));
t('maxmove-evicted-represented',{evictionBoundaryAnchored:false,recordPreviouslyEvicted:true},V('REJECT','evicted-record-represented-as-first-seen'));
t('snap-continuity-sig-only',{continuityProofBasis:'signature-over-rotation-only'},V('REJECT','continuity-proof-regenerable-by-stolen-half'));
t('snap-continuity-no-nonce',{continuityBindsFreshNonce:false},V('HELD','continuity-proof-not-bound-to-anchor-and-nonce'));
t('bestbest-offset-unstated',{anchorClockOffsetSec:null},V('HELD','anchor-clock-offset-unstated'));
t('bestbest-interval-straddles',{observedAtSec:1030,anchorClockOffsetSec:0},V('HELD','compromise-interval-straddles-record-time'));
t('bestbest-compromise-before-record',{observedAtSec:900,anchorClockOffsetSec:0},V('REJECT','compromise-before-record-anchor-bound'));
t('bestbest-clock-behind-flips-verdict',{observedAtSec:1030,anchorClockOffsetSec:120},V('REJECT','compromise-before-record-anchor-bound'));
console.log(`${pass}/${pass+fail}`);
if(fail) process.exit(1);
