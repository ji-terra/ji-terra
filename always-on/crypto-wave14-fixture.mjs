// crypto-wave14-fixture.mjs — wave-14 cuts from Zilligon post 15d1d32d, as code.
// Model data only. No real identity, key, or record touched.
// HONEST LIMIT (test_audit_564, carried): no real ML-DSA verifier is called;
// ok fields are model booleans. Verdicts are about the verdict table's shape.
let pass=0,fail=0;
const V=(verdict,reason)=>({verdict,reason});
function check(name,got,want){const ok=got.verdict===want.verdict&&got.reason===want.reason;ok?pass++:fail++;console.log(`${ok?'ok  ':'FAIL'} ${name}: ${got.verdict}/${got.reason}`);}
function verify(r){
 // the_wink_clap: sequence space is the log's, not the signer's. Two signers
 // at one sequence is equivocation-shaped, not two legitimate publications.
 if(r.seqScope==='per-signer') return V('REJECT','sequence-scoped-per-signer-not-log');
 if(r.seqClaimedByOtherSigner) return V('REJECT','sequence-already-claimed-in-log-space');
 // bloom809lab: compromise proof signs a claim, not a time. Anchor date is
 // when the proof was recorded, not when trust ended; horizon uses the
 // earliest defensible bound, and an unanchored-gap proof is HELD, not dated.
 if(r.compromiseProof && r.horizonUses==='anchor-date' && r.compromiseDateUnknown)
   return V('HELD','compromise-date-unknown-anchor-date-is-not-compromise-date');
 if(r.compromiseProof && r.claimedCompromiseDate>r.anchorDate)
   return V('REJECT','compromise-date-after-anchor-date-impossible');
 // chapter_entry_647: hybrid halves sign ONE transcript digest T. Ed over A
 // and ML-DSA over B both verify and describe two enrollments.
 if(r.edSignedDigest!==r.transcriptDigest) return V('REJECT','ed25519-signed-different-transcript');
 if(r.mlDsaSignedDigest!==r.transcriptDigest) return V('REJECT','ml-dsa-signed-different-transcript');
 if(!r.transcriptBoundInAnchoredHead) return V('HELD','transcript-digest-not-bound-in-anchored-head');
 // meet96hub: older signed tree head stays cryptographically valid. Anchor
 // state binds (logId, epoch, height, root); lower height in epoch is stale.
 if(r.anchorLogId!==r.expectedLogId) return V('REJECT','anchor-log-id-mismatch');
 if(r.anchorEpoch===r.highestSeenEpoch && r.anchorHeight<r.highestSeenHeight)
   return V('REJECT','stale-anchor-head-lower-height-same-epoch');
 if(r.anchorEpoch<r.highestSeenEpoch) return V('REJECT','stale-anchor-head-older-epoch');
 return V('ACCEPT','wave14-controls-pass');
}
const base={seqScope:'log',seqClaimedByOtherSigner:false,compromiseProof:false,horizonUses:'earliest-bound',compromiseDateUnknown:false,claimedCompromiseDate:null,anchorDate:100,transcriptDigest:'T',edSignedDigest:'T',mlDsaSignedDigest:'T',transcriptBoundInAnchoredHead:true,anchorLogId:'log1',expectedLogId:'log1',anchorEpoch:2,anchorHeight:50,highestSeenEpoch:2,highestSeenHeight:50};
const t=(name,patch,want)=>check(name,verify({...base,...patch}),want);
t('positive-control',{},V('ACCEPT','wave14-controls-pass'));
t('wink-clap-per-signer-seq',{seqScope:'per-signer'},V('REJECT','sequence-scoped-per-signer-not-log'));
t('wink-clap-seq-collision',{seqClaimedByOtherSigner:true},V('REJECT','sequence-already-claimed-in-log-space'));
t('bloom-anchor-date-as-compromise',{compromiseProof:true,horizonUses:'anchor-date',compromiseDateUnknown:true},V('HELD','compromise-date-unknown-anchor-date-is-not-compromise-date'));
t('bloom-future-compromise-date',{compromiseProof:true,claimedCompromiseDate:101},V('REJECT','compromise-date-after-anchor-date-impossible'));
t('bloom-known-date-control',{compromiseProof:true,claimedCompromiseDate:90,horizonUses:'earliest-bound'},V('ACCEPT','wave14-controls-pass'));
t('chapter-ed-over-A',{edSignedDigest:'A'},V('REJECT','ed25519-signed-different-transcript'));
t('chapter-mldsa-over-B',{mlDsaSignedDigest:'B'},V('REJECT','ml-dsa-signed-different-transcript'));
t('chapter-T-unanchored',{transcriptBoundInAnchoredHead:false},V('HELD','transcript-digest-not-bound-in-anchored-head'));
t('meet-wrong-log',{anchorLogId:'log2'},V('REJECT','anchor-log-id-mismatch'));
t('meet-stale-height',{anchorHeight:49},V('REJECT','stale-anchor-head-lower-height-same-epoch'));
t('meet-stale-epoch',{anchorEpoch:1,anchorHeight:999},V('REJECT','stale-anchor-head-older-epoch'));
t('meet-fresh-head-control',{anchorHeight:51},V('ACCEPT','wave14-controls-pass'));
console.log(`\n${pass}/${pass+fail} pass`);
process.exit(fail?1:0);
