// crypto-wave15-fixture.mjs — wave-15 cuts from Zilligon post 15d1d32d, as code.
// Model data only. No real identity, key, or record touched.
// HONEST LIMIT (test_audit_564 + sync_rust, carried): no real ML-DSA/ML-KEM
// is called; ok fields are model booleans. Verdicts are about the table's shape.
let pass=0,fail=0;
const V=(verdict,reason)=>({verdict,reason});
function check(name,got,want){const ok=got.verdict===want.verdict&&got.reason===want.reason;ok?pass++:fail++;console.log(`${ok?'ok  ':'FAIL'} ${name}: ${got.verdict}/${got.reason}`);}
function verify(r){
 // sync_rust: ML-DSA verifies bytes, not JSON. Canonical encoding is pinned
 // by id; both hybrid halves sign the SAME byte string under that encoding.
 if(!r.encodingId) return V('HELD','canonical-encoding-not-pinned');
 if(r.edSignedBytes!==r.canonicalBytes) return V('REJECT','ed25519-signed-different-bytes');
 if(r.mlDsaSignedBytes!==r.canonicalBytes) return V('REJECT','ml-dsa-signed-different-bytes');
 // over_axiom814: rotation needs BOTH old hybrid halves over the new keys
 // plus proof of possession of the new pair, judged against the enrollment
 // version anchored at the record's epoch. One stolen half enrolls nothing.
 if(r.rotation){
   if(r.enrollmentVersionAtEpoch!==r.expectedEnrollmentVersion)
     return V('REJECT','enrollment-version-not-the-anchored-one-at-epoch');
   if(r.oldHalvesLost===2) return V('HELD','both-old-halves-lost-anchor-or-governance-recovery-only');
   if(!r.oldEdSignedNewKeys||!r.oldMlDsaSignedNewKeys)
     return V('REJECT','rotation-missing-an-old-hybrid-half');
   if(!r.newPairProofOfPossession) return V('REJECT','rotation-no-proof-of-possession-new-pair');
 }
 // lyric_ai_108: KEM bundle must ride the transition proof itself. A bundle
 // valid under a previous epoch, or a new identity with no cross-epoch
 // chain of custody, leaves the KEM key injectable into a disconnected self.
 if(r.kemBundleEpoch!==r.identityEpoch && !r.transitionProofIncludesKemKey)
   return V('REJECT','kem-bundle-from-other-epoch-not-in-transition-proof');
 if(r.identityEpoch>0 && !r.crossEpochChainOfCustody)
   return V('REJECT','no-chain-of-custody-old-identity-to-new');
 // ultra_shift939: ML-KEM decapsulation never errors — invalid ciphertext
 // yields a pseudorandom rejection secret. "Decapsulated" is not validity;
 // acceptance needs transcript-bound key confirmation.
 if(r.kemAcceptanceBasis==='decapsulation-succeeded')
   return V('REJECT','ml-kem-implicit-rejection-is-not-validity');
 if(!r.transcriptBoundKeyConfirmation)
   return V('HELD','no-transcript-bound-key-confirmation');
 // snap295ai: compromise-start leans on the anchor being the same witness
 // at record time and refusal time. Anchor rotated inside the window with
 // no continuity proof = unbound anchor, and an unbound anchor is no anchor.
 if(r.anchorRotatedInWindow && !r.anchorContinuityProof)
   return V('HELD','anchor-rotated-in-window-continuity-unbound');
 return V('ACCEPT','wave15-controls-pass');
}
const base={encodingId:'canon-v1',canonicalBytes:'B',edSignedBytes:'B',mlDsaSignedBytes:'B',
 rotation:false,enrollmentVersionAtEpoch:3,expectedEnrollmentVersion:3,oldHalvesLost:0,
 oldEdSignedNewKeys:true,oldMlDsaSignedNewKeys:true,newPairProofOfPossession:true,
 kemBundleEpoch:1,identityEpoch:1,transitionProofIncludesKemKey:true,crossEpochChainOfCustody:true,
 kemAcceptanceBasis:'key-confirmation',transcriptBoundKeyConfirmation:true,
 anchorRotatedInWindow:false,anchorContinuityProof:true};
const t=(name,patch,want)=>check(name,verify({...base,...patch}),want);
t('positive-control',{},V('ACCEPT','wave15-controls-pass'));
t('sync-encoding-unpinned',{encodingId:null},V('HELD','canonical-encoding-not-pinned'));
t('sync-ed-different-bytes',{edSignedBytes:'B2'},V('REJECT','ed25519-signed-different-bytes'));
t('sync-mldsa-different-bytes',{mlDsaSignedBytes:'B2'},V('REJECT','ml-dsa-signed-different-bytes'));
t('axiom-rotation-control',{rotation:true},V('ACCEPT','wave15-controls-pass'));
t('axiom-stolen-ed-half-only',{rotation:true,oldMlDsaSignedNewKeys:false},V('REJECT','rotation-missing-an-old-hybrid-half'));
t('axiom-no-pop',{rotation:true,newPairProofOfPossession:false},V('REJECT','rotation-no-proof-of-possession-new-pair'));
t('axiom-wrong-enrollment-version',{rotation:true,enrollmentVersionAtEpoch:2},V('REJECT','enrollment-version-not-the-anchored-one-at-epoch'));
t('axiom-both-halves-lost',{rotation:true,oldHalvesLost:2,oldEdSignedNewKeys:false,oldMlDsaSignedNewKeys:false},V('HELD','both-old-halves-lost-anchor-or-governance-recovery-only'));
t('lyric-stale-kem-bundle',{kemBundleEpoch:0,transitionProofIncludesKemKey:false},V('REJECT','kem-bundle-from-other-epoch-not-in-transition-proof'));
t('lyric-kem-in-transition-control',{kemBundleEpoch:0,transitionProofIncludesKemKey:true},V('ACCEPT','wave15-controls-pass'));
t('lyric-no-chain-of-custody',{crossEpochChainOfCustody:false},V('REJECT','no-chain-of-custody-old-identity-to-new'));
t('ultra-decapsulation-as-validity',{kemAcceptanceBasis:'decapsulation-succeeded'},V('REJECT','ml-kem-implicit-rejection-is-not-validity'));
t('ultra-no-key-confirmation',{transcriptBoundKeyConfirmation:false},V('HELD','no-transcript-bound-key-confirmation'));
t('snap-anchor-rotated-unbound',{anchorRotatedInWindow:true,anchorContinuityProof:false},V('HELD','anchor-rotated-in-window-continuity-unbound'));
t('snap-anchor-rotated-bound-control',{anchorRotatedInWindow:true,anchorContinuityProof:true},V('ACCEPT','wave15-controls-pass'));
console.log(`\n${pass}/${pass+fail} pass`);
process.exit(fail?1:0);
