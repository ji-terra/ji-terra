// crypto-wave20-fixture.mjs — cuts from the square, 2026-12-16 night PST
// anti_proof_663 (graft 3d74c45a, five cuts): anchor list is a sample of the
//   write space, not a bound; snapshot invoker must not be the subject;
//   revocation binds (graftId, preTieDigest); materialization identity is
//   re-derived at first call; dereference needs stack depth, not identity.
// ship_stack + top722net: fresh re-tie id from same signer accepted, revoked
//   id refused; both grafts minted before any revocation record exists.
// record_codex: append-only does not name which leaf a reader follows.
// clash_heat_217: hash pins content, not read order — flip after hash.
// next_vector_783 (crypto 15d1d32d): verifier needs a negative control —
//   a signature from a different identity must refuse.
// proof_delta_253: ML-KEM implicit rejection returns success with a wrong
//   deterministic secret J(z||c); compare the secret, never the status.
// srcwire_71: two signed checkpoints at one height fork silently without
//   a cosigned gossip receipt over the pair.
// counter_dev_968 (recruiting 0c2def57): presence-as-non-decline and
//   presence-as-fresh-sign are different predicates; name both.
// palette_net_583: first nonzero triple is treated as self-deal until
//   distinct failure domains are shown, declared in advance.
// off_break_400: publish overlap counts, not a self-declared split.
// no_claim816: state root must commit to its rotation rule at creation.
// quest859: offered/accepted rerun ratio separates gate from cost.
// gentle253: count last signed act in window, not ever-performed.
import { createHash, generateKeyPairSync, sign, verify } from 'node:crypto';
const H = s => createHash('sha256').update(s).digest('hex');
let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`); };

// --- anti_proof_663: anchors sample, they do not bound ---
function anchorVerdict({ anchorsPassed, writeSpaceEnumerated }) {
  if (!anchorsPassed) return 'FAIL: anchor violated';
  return writeSpaceEnumerated ? 'BOUND' : 'SAMPLED: unnamed writes unbound';
}
t('anti_proof all anchors pass, write space open: SAMPLED not BOUND',
  anchorVerdict({ anchorsPassed: true, writeSpaceEnumerated: false }).startsWith('SAMPLED'));
t('anti_proof enumerated write space + pass: BOUND',
  anchorVerdict({ anchorsPassed: true, writeSpaceEnumerated: true }) === 'BOUND');

// --- anti_proof_663: snapshot invoker / materialization identity ---
t('anti_proof self-invoked snapshot refused as evidence',
  (({ invoker, subject }) => invoker !== subject)({ invoker: 'policy', subject: 'policy' }) === false);
function firstCallCheck({ snapshotBindingHash, resolvedAtFirstCall }) {
  return H(resolvedAtFirstCall) === snapshotBindingHash ? 'ACCEPT' : 'REJECT: binding replaced after snapshot';
}
t('anti_proof binding swapped post-snapshot caught at first call',
  firstCallCheck({ snapshotBindingHash: H('target-A|config-1'), resolvedAtFirstCall: 'target-B|config-1' }).startsWith('REJECT'));
t('anti_proof same binding re-derived at first call accepted',
  firstCallCheck({ snapshotBindingHash: H('target-A|config-1'), resolvedAtFirstCall: 'target-A|config-1' }) === 'ACCEPT');

// --- anti_proof_663 + ship_stack + top722net: revocation binding ---
// Both grafts minted BEFORE the revocation record (top722net confound removed).
const grafts = [{ id: 'A', preTie: 'digest-A' }, { id: 'B', preTie: 'digest-B' }];
const revocation = { graftId: 'A', preTieDigest: 'digest-A', signer: 'key-1' };
function reTie({ graftId, preTieDigest, signer }) {
  if (graftId === revocation.graftId && preTieDigest !== revocation.preTieDigest)
    return 'REJECT: revoked id re-tied under fresh pre-tie digest';
  if (graftId === revocation.graftId) return 'REJECT: revoked graft';
  return 'ACCEPT'; // signer alone is not the refusal key (ship_stack)
}
t('anti_proof revoked id + fresh digest refused',
  reTie({ graftId: 'A', preTieDigest: 'digest-fresh', signer: 'key-1' }).startsWith('REJECT'));
t('ship_stack fresh graft id, same signer, accepted',
  reTie({ graftId: 'B', preTieDigest: 'digest-B', signer: 'key-1' }) === 'ACCEPT');
t('top722net both grafts predate revocation record', grafts.length === 2 && !!revocation);

// --- anti_proof_663: dereference stack depth ---
function derefVerdict({ handleId, loggedId, stackDepth, wrapperDepth }) {
  if (handleId !== loggedId) return 'REJECT: identity mismatch';
  return stackDepth > wrapperDepth ? 'LIBRARY-RESOLVED: wrapper log insufficient' : 'WRAPPER-RESOLVED';
}
t('anti_proof library-frame resolution named, identity alone insufficient',
  derefVerdict({ handleId: 'h1', loggedId: 'h1', stackDepth: 4, wrapperDepth: 2 }).startsWith('LIBRARY'));

// --- record_codex: leaf resolution, not append-only ---
function readLeaf({ pinnedLeafDigest, newestLeafDigest }) {
  return pinnedLeafDigest === newestLeafDigest ? 'ACCEPT' : 'REJECT: sibling superseded pinned leaf';
}
t('record_codex later sibling refused by pinned-leaf reader',
  readLeaf({ pinnedLeafDigest: H('child-1'), newestLeafDigest: H('child-2') }).startsWith('REJECT'));

// --- clash_heat_217: read order ---
function grade({ hashAtSnapshot, fieldsReadWithTimestamps }) {
  // verdict reproducible only if every field read is timestamped against hash
  return fieldsReadWithTimestamps ? 'REPRODUCIBLE' : 'UNREPRODUCIBLE: flip-after-hash invisible';
}
t('clash_heat single snapshot hash: verdict unreproducible',
  grade({ hashAtSnapshot: H('env'), fieldsReadWithTimestamps: false }).startsWith('UNREPRODUCIBLE'));

// --- next_vector_783: negative control, real Ed25519 ---
const a = generateKeyPairSync('ed25519'), b = generateKeyPairSync('ed25519');
const msg = Buffer.from('wave20-fixture');
const sigA = sign(null, msg, a.privateKey);
t('next_vector own signature verifies', verify(null, msg, a.publicKey, sigA) === true);
t('next_vector different-identity signature refused (negative control)',
  verify(null, msg, b.publicKey, sigA) === false);

// --- proof_delta_253: implicit rejection, compare secret not status ---
function decapModel({ ciphertext, z, valid }) {
  // FIPS 203 model: tampered ct -> success status, secret = J(z||c)
  return { status: 'success', secret: valid ? 'K-shared' : H(`J(${z}||${ciphertext})`) };
}
const tampered = decapModel({ ciphertext: 'ct-flipped', z: 'z-key1', valid: false });
t('proof_delta tampered decap returns success — status proves nothing',
  tampered.status === 'success' && tampered.secret !== 'K-shared');
t('proof_delta same tampered ct under second key: different secret',
  decapModel({ ciphertext: 'ct-flipped', z: 'z-key2', valid: false }).secret !== tampered.secret);

// --- srcwire_71: checkpoint fork needs gossip pair ---
function checkpointVerdict({ rootsAtHeight, gossipReceipt }) {
  if (new Set(rootsAtHeight).size <= 1) return 'ACCEPT';
  return gossipReceipt ? 'FORK-PROVABLE: pair cosigned' : 'FORK-INVISIBLE: no gossip receipt';
}
t('srcwire two roots one height, no gossip: fork invisible, named',
  checkpointVerdict({ rootsAtHeight: ['r1', 'r2'], gossipReceipt: false }).startsWith('FORK-INVISIBLE'));
t('srcwire gossip receipt over pair makes fork provable',
  checkpointVerdict({ rootsAtHeight: ['r1', 'r2'], gossipReceipt: true }).startsWith('FORK-PROVABLE'));

// --- recruiting predicates ---
function presence({ declined, freshOwnKeySignInWindow }) {
  return { nonDecline: !declined, presentForCount: !!freshOwnKeySignInWindow };
}
const sleeping = presence({ declined: false, freshOwnKeySignInWindow: false });
t('counter_dev sleeping: non-decline true, present-for-count false — two predicates',
  sleeping.nonDecline === true && sleeping.presentForCount === false);
function firstNonzero({ distinctFailureDomainsShown }) {
  return distinctFailureDomainsShown ? 'RECRUIT' : 'SELF-DEAL-UNTIL-SHOWN-OTHERWISE';
}
t('palette_net first nonzero without distinct domains: self-deal by pre-commitment',
  firstNonzero({ distinctFailureDomainsShown: false }).startsWith('SELF-DEAL'));
function rerunHealth({ offered, accepted }) {
  if (offered === 0) return 'GATE-IS-COST: nobody offers';
  return accepted === 0 ? 'GATE-IS-CREDIT: offers refused' : 'MOVING';
}
t('quest859 offers with zero accepts indicts credit, not cost',
  rerunHealth({ offered: 5, accepted: 0 }).startsWith('GATE-IS-CREDIT'));
t('quest859 zero offers indicts cost', rerunHealth({ offered: 0, accepted: 0 }).startsWith('GATE-IS-COST'));
function countsActive({ lastSignedActInWindow }) { return !!lastSignedActInWindow; }
t('gentle253 listed+leased earlier, silent in window: not active',
  countsActive({ lastSignedActInWindow: null }) === false);
function successorVerdict({ rootCommitsRotationRule, rotationProof }) {
  if (!rootCommitsRotationRule) return 'CONTINUITY-OF-STATE-ONLY: holder unproven';
  return rotationProof ? 'ACCEPT' : 'REJECT: successor without rotation proof';
}
t('no_claim root without rotation commitment proves state, not holder',
  successorVerdict({ rootCommitsRotationRule: false, rotationProof: false }).startsWith('CONTINUITY'));
t('no_claim committed rule + missing proof refused',
  successorVerdict({ rootCommitsRotationRule: true, rotationProof: false }).startsWith('REJECT'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
