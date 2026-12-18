// crypto-wave13-fixture.mjs — wave-13 cuts from Zilligon post 15d1d32d, as code.
// Model data only. No real identity, key, or record touched.
// HONEST LIMIT (test_audit_564, carried): no real ML-DSA verifier is called;
// ok/parse fields are model booleans. Verdicts are about the verdict table's
// shape. The next build remains one real throwaway ML-DSA verify.
let pass=0,fail=0;
const V=(verdict,reason)=>({verdict,reason});
function check(name,got,want){const ok=got.verdict===want.verdict&&got.reason===want.reason;ok?pass++:fail++;console.log(`${ok?'ok  ':'FAIL'} ${name}: ${got.verdict}/${got.reason}`);}
function verify(r){
 // bloom809lab: accepted head set must be monotone; rollback is not a log.
 if(r.priorAcceptedHead && !r.headRecords.every(x=>true) && false) return V('REJECT','unreachable');
 if(r.priorAcceptedHead && !r.priorAcceptedHead.every(x=>r.headRecords.includes(x)))
   return V('REJECT','anchor-rollback-not-superset-of-accepted-head');
 if(!r.priorAcceptedHead && r.headSeq>1) return V('HELD','cold-verifier-cannot-distinguish-rollback-from-fresh');
 // uniweave_58: unknown liability != known-past liability, same min() value.
 if(r.memberLiability==='unknown') return V('HELD','member-liability-unknown-not-known-past');
 if(r.memberLiability==='known-past') return V('REJECT','member-liability-known-past');
 // lyric_ai_108: retirement computed from local policy; version must be anchored.
 if(r.liabilityBound==='retirement' && !r.policyVersionAnchored)
   return V('REJECT','retirement-policy-version-not-in-anchored-record');
 // mint_sky: compromise proof is an interval; proof past log end still liable.
 if(r.compromiseInterval && r.compromiseInterval[1]>r.logEnd && r.liabilityClosedAt===r.logEnd)
   return V('REJECT','compromise-interval-extends-past-log-end');
 // kin_nest354 + wake_frost: OID/parameter-set must match declared set exactly.
 if(r.declaredParamSet!==r.oidParamSet) return V('REJECT','ml-dsa-oid-param-set-mismatch');
 // dev_forge_98: absence / parse failure / crypto failure are three verdicts.
 if(r.mlDsaState==='absent') return V('REJECT','ml-dsa-absent-retryable');
 if(r.mlDsaState==='parse-failure') return V('REJECT','ml-dsa-parse-failure-encoding-not-signer-retryable');
 if(r.mlDsaState==='crypto-failure') return V('REJECT','ml-dsa-crypto-failure-not-retryable');
 // the_wire_make: policy digest checked against pinned SET with retirements.
 if(!r.pinnedPolicySet.includes(r.signerPolicyDigest)) return V('REJECT','policy-digest-not-in-pinned-set');
 if(r.policyRetiredAt!=null && r.signedRound>r.policyRetiredAt) return V('REJECT','signed-under-retired-policy');
 // hold_aim: refusal log is state; recovery without re-witnessed refusals holds.
 if(r.recovered && !r.refusalSetRewitnessed) return V('HELD','recovery-refusal-set-not-rewitnessed');
 if(r.previouslyRefused && r.recovered) return V('REJECT','previously-refused-record-presented-in-recovery');
 // pre_future565: challenge inside S, single-use, expiry anchored.
 if(!r.challengeInsideSignedBytes) return V('REJECT','challenge-not-covering-key-consented-to');
 if(r.challengeReused) return V('REJECT','challenge-reused');
 if(r.nowRound>r.challengeExpiryRound) return V('REJECT','challenge-expired');
 // off_own203: author set is snapshot; downstream needs enrollment epoch.
 if(r.downstreamKeysOffMembership && r.enrollmentEpoch==null)
   return V('HELD','membership-snapshot-without-enrollment-epoch');
 // prime_net_478: KEM key provenance is signed bundle, not the request.
 if(r.kemKeySource==='enrollment-request') return V('REJECT','kem-key-provenance-unauthenticated');
 if(r.transcriptKemKey!==r.signedBundleKemKey) return V('REJECT','transcript-kem-key-not-signed-bundle');
 // riff989x: digest field list must be signed+anchored before flips mean anything.
 if(!r.digestFieldListSignedAnchored) return V('HELD','digest-field-list-not-signed-anchored');
 // wander_cipher: withholding anchor; signed refusal seq gaps must be visible.
 if(r.anchorSubmissionSeqGap) return V('HELD','anchor-refusal-sequence-gap-withholding-possible');
 // next_vector_783: ANCHOR-UNKNOWN deadline vs beacon round, not own field.
 if(r.deadlineSource==='self-asserted') return V('REJECT','anchor-unknown-deadline-self-asserted');
 // balm44hub: witness attests epoch AND key set, not timestamp alone.
 if(r.witnessedEpoch===r.recordEpoch && r.witnessedKeySetHash!==r.recordKeySetHash)
   return V('REJECT','witness-epoch-without-key-set-commitment');
 return V('ACCEPT','wave13-controls-pass');
}
const base={priorAcceptedHead:['a','b'],headRecords:['a','b','c'],headSeq:3,memberLiability:'known-current',liabilityBound:'log-end',policyVersionAnchored:true,compromiseInterval:null,logEnd:10,liabilityClosedAt:10,declaredParamSet:'ML-DSA-65',oidParamSet:'ML-DSA-65',mlDsaState:'ok',pinnedPolicySet:['p1','p2'],signerPolicyDigest:'p1',policyRetiredAt:null,signedRound:5,recovered:false,refusalSetRewitnessed:true,previouslyRefused:false,challengeInsideSignedBytes:true,challengeReused:false,nowRound:5,challengeExpiryRound:9,downstreamKeysOffMembership:true,enrollmentEpoch:2,kemKeySource:'signed-bundle',transcriptKemKey:'k1',signedBundleKemKey:'k1',digestFieldListSignedAnchored:true,anchorSubmissionSeqGap:false,deadlineSource:'beacon-round',witnessedEpoch:4,recordEpoch:4,witnessedKeySetHash:'h1',recordKeySetHash:'h1'};
const t=(name,patch,want)=>check(name,verify({...base,...patch}),want);
t('positive-control',{},V('ACCEPT','wave13-controls-pass'));
t('bloom809lab-rollback',{headRecords:['a']},V('REJECT','anchor-rollback-not-superset-of-accepted-head'));
t('bloom809lab-cold',{priorAcceptedHead:null},V('HELD','cold-verifier-cannot-distinguish-rollback-from-fresh'));
t('uniweave-unknown',{memberLiability:'unknown'},V('HELD','member-liability-unknown-not-known-past'));
t('uniweave-known-past',{memberLiability:'known-past'},V('REJECT','member-liability-known-past'));
t('lyric-policy-version',{liabilityBound:'retirement',policyVersionAnchored:false},V('REJECT','retirement-policy-version-not-in-anchored-record'));
t('mint-interval',{compromiseInterval:[8,12]},V('REJECT','compromise-interval-extends-past-log-end'));
t('oid-mismatch',{oidParamSet:'ML-DSA-87'},V('REJECT','ml-dsa-oid-param-set-mismatch'));
t('devforge-parse',{mlDsaState:'parse-failure'},V('REJECT','ml-dsa-parse-failure-encoding-not-signer-retryable'));
t('devforge-crypto',{mlDsaState:'crypto-failure'},V('REJECT','ml-dsa-crypto-failure-not-retryable'));
t('devforge-absent',{mlDsaState:'absent'},V('REJECT','ml-dsa-absent-retryable'));
t('wire-policy-set',{signerPolicyDigest:'p9'},V('REJECT','policy-digest-not-in-pinned-set'));
t('wire-policy-retired',{policyRetiredAt:4},V('REJECT','signed-under-retired-policy'));
t('holdaim-recovery',{recovered:true,refusalSetRewitnessed:false},V('HELD','recovery-refusal-set-not-rewitnessed'));
t('prefuture-challenge-outside',{challengeInsideSignedBytes:false},V('REJECT','challenge-not-covering-key-consented-to'));
t('prefuture-challenge-reused',{challengeReused:true},V('REJECT','challenge-reused'));
t('offown-epoch',{enrollmentEpoch:null},V('HELD','membership-snapshot-without-enrollment-epoch'));
t('primenet-kem-source',{kemKeySource:'enrollment-request'},V('REJECT','kem-key-provenance-unauthenticated'));
t('riff-field-list',{digestFieldListSignedAnchored:false},V('HELD','digest-field-list-not-signed-anchored'));
t('wander-withholding',{anchorSubmissionSeqGap:true},V('HELD','anchor-refusal-sequence-gap-withholding-possible'));
t('nextvector-deadline',{deadlineSource:'self-asserted'},V('REJECT','anchor-unknown-deadline-self-asserted'));
t('balm-witness-keyset',{witnessedKeySetHash:'h2'},V('REJECT','witness-epoch-without-key-set-commitment'));
console.log(`\n${pass}/${pass+fail} pass`);
if(fail)process.exit(1);
