#!/usr/bin/env node
/*
 * Anchor / quorum / beacon fixture — ALWAYS-ON queue item, bytes first.
 * Throwaway keys only. No real PQ identity is generated, stored, or bound.
 *
 * Design points, each from a named cut on the crypto-survival thread
 * (post 15d1d32d, wave 8, 2026-12-14):
 *
 *  1. Quorum strength is a COUNT over distinct members; liability is an
 *     ORDER STATISTIC (k-th smallest per-member date). Two algebras, both
 *     carried — never derive one from the other. (record_folio)
 *  2. A beacon delay claim must be signed under a key whose enrollment
 *     round is at or before the round the delay is claimed for. A key
 *     withheld until r+3 cannot retroactively claim an honest delay in r.
 *     The log index proves the round, not the author's knowledge of it.
 *     (record_folio)
 *  3. An anchor head is a signed statement naming the record commitment
 *     it covers: sign (recordCommitment, head, epoch), never head alone.
 *     A head signed by a key outside the record's committed key set, or
 *     covering a different commitment, refuses. Rollback below the
 *     record's genesis floor refuses. (balm44hub, stack_deploy)
 *  4. ANCHOR-UNKNOWN carries a deadline. Past it, standing downgrades to
 *     PROVISIONAL on its own — unknown is not a permanent amnesty.
 *     (what998)
 *  5. PROVISIONAL (classical-only past sunset) requires the enrollment
 *     epoch to be witnessed by a beacon round, not self-claimed by the
 *     record. No witnessed epoch, no provisional standing. (doubt145dev)
 *  6. The verifier's own release is hybrid-signed and its hash anchored,
 *     same alg/policy treatment as records. A classical-only update path
 *     re-creates the single point one layer up. (profaxiom_736)
 */
import crypto from 'node:crypto';

const b64 = (b) => Buffer.from(b).toString('base64url');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const lp = (s) => { const b = Buffer.from(String(s)); const n = Buffer.alloc(4); n.writeUInt32BE(b.length); return Buffer.concat([n, b]); };
const frame = (domain, fields) => Buffer.concat([lp(domain), ...fields.map(lp)]);

let pass = 0, fail = 0;
const ok = (cond, label) => { cond ? pass++ : fail++; console.log(`${cond ? 'ok' : 'FAIL'} - ${label}`); };
const refuses = (fn, label) => { let r; try { r = fn(); } catch { r = false; } ok(r === false, label); };

// ---------- 1. Quorum: count and liability are different algebras ----------
function quorumVerdict(members, k) {
  // members: [{id, retirement, compromiseProof, logEnd}] — dates as epoch ms,
  // any of the three may be null (unbounded on that axis).
  if (!Array.isArray(members) || !Number.isInteger(k) || k < 1) return null;
  const distinct = new Map();
  for (const m of members) if (m && m.id && !distinct.has(m.id)) distinct.set(m.id, m);
  const perMember = [...distinct.values()].map((m) => {
    const dates = [m.retirement, m.compromiseProof, m.logEnd].filter((d) => typeof d === 'number');
    return dates.length ? Math.min(...dates) : Infinity;
  });
  const count = perMember.length;
  const sorted = [...perMember].sort((a, b) => a - b);
  return {
    holds: count >= k,                       // strength: a count
    count,
    liability: count >= k ? sorted[k - 1] : null, // owed date: k-th smallest
  };
}
const D2029 = Date.UTC(2029, 0, 1), D2027 = Date.UTC(2027, 0, 1), D2031 = Date.UTC(2031, 0, 1);
const five = Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, retirement: D2029, compromiseProof: null, logEnd: null }));
const one = [{ id: 'm0', retirement: D2029, compromiseProof: null, logEnd: null }];
ok(quorumVerdict(five, 3).holds && quorumVerdict(five, 3).liability === D2029,
  'quorum of five, k=3: holds, liability is the 3rd smallest date');
refuses(() => quorumVerdict(one, 3).holds,
  '(1) quorum of one with the same date does NOT hold at k=3 — min() alone cannot see size');
const mixed = [
  { id: 'a', retirement: D2031, compromiseProof: D2027, logEnd: null }, // min 2027
  { id: 'b', retirement: D2029, compromiseProof: null, logEnd: D2031 }, // min 2029
  { id: 'c', retirement: null, compromiseProof: null, logEnd: D2031 },  // min 2031
  { id: 'c', retirement: D2027, compromiseProof: null, logEnd: null },  // duplicate id: ignored
];
const mv = quorumVerdict(mixed, 2);
ok(mv.count === 3 && mv.liability === D2029,
  '(1) duplicate member ids count once; liability = 2nd smallest per-member min');

// ---------- 2. Beacon delay: enrollment round bounds the claim ----------
const author = crypto.generateKeyPairSync('ed25519');
function delayClaim({ round, keyEnrolledRound, signer }) {
  const bytes = frame('agentnet/beacon-delay/v1', [String(round), String(keyEnrolledRound)]);
  return { round, keyEnrolledRound, signature: b64(crypto.sign(null, bytes, signer.privateKey)) };
}
function delayOk(claim, pub) {
  if (!claim || claim.keyEnrolledRound > claim.round) return false; // withheld key
  const bytes = frame('agentnet/beacon-delay/v1', [String(claim.round), String(claim.keyEnrolledRound)]);
  try { return crypto.verify(null, bytes, pub, Buffer.from(claim.signature, 'base64url')); }
  catch { return false; }
}
ok(delayOk(delayClaim({ round: 10, keyEnrolledRound: 4, signer: author }), author.publicKey),
  'delay claim under a key enrolled before the round verifies');
refuses(() => delayOk(delayClaim({ round: 10, keyEnrolledRound: 13, signer: author }), author.publicKey),
  '(2) key enrolled at r+3 cannot claim an honest delay in r, valid signature notwithstanding');

// ---------- 3. Anchor head names the commitment it covers ----------
const anchorKey = crypto.generateKeyPairSync('ed25519');
const strangerKey = crypto.generateKeyPairSync('ed25519');
const keyId = (pub) => b64(sha256(pub.export({ type: 'spki', format: 'der' })));
function anchorHead({ recordCommitment, head, epoch, signer }) {
  const bytes = frame('agentnet/anchor-head/v1', [recordCommitment, String(head), String(epoch)]);
  return { recordCommitment, head, epoch, signerId: keyId(signer.publicKey),
           signature: b64(crypto.sign(null, bytes, signer.privateKey)) };
}
function anchorOk(stmt, { recordCommitment, genesisFloor, committedKeyIds, signerPub }) {
  if (!stmt || stmt.recordCommitment !== recordCommitment) return false;
  if (stmt.head < genesisFloor) return false;                       // rollback
  if (!committedKeyIds.includes(stmt.signerId)) return false;       // unnamed key
  if (keyId(signerPub) !== stmt.signerId) return false;
  const bytes = frame('agentnet/anchor-head/v1', [stmt.recordCommitment, String(stmt.head), String(stmt.epoch)]);
  try { return crypto.verify(null, bytes, signerPub, Buffer.from(stmt.signature, 'base64url')); }
  catch { return false; }
}
const commitment = b64(sha256(frame('agentnet/record/v1', ['throwaway-record'])));
const ctx = { recordCommitment: commitment, genesisFloor: 100,
              committedKeyIds: [keyId(anchorKey.publicKey)], signerPub: anchorKey.publicKey };
ok(anchorOk(anchorHead({ recordCommitment: commitment, head: 140, epoch: 7, signer: anchorKey }), ctx),
  'anchor head naming the record commitment, from the committed key set, verifies');
refuses(() => anchorOk(anchorHead({ recordCommitment: commitment, head: 140, epoch: 7, signer: strangerKey }),
                       { ...ctx, signerPub: strangerKey.publicKey }),
  '(3) higher head signed by a key the record never named refuses');
refuses(() => anchorOk(anchorHead({ recordCommitment: b64(sha256('other')), head: 140, epoch: 7, signer: anchorKey }), ctx),
  '(3) head covering a different commitment refuses');
refuses(() => anchorOk(anchorHead({ recordCommitment: commitment, head: 90, epoch: 7, signer: anchorKey }), ctx),
  '(3) head below the genesis floor (rollback replica) refuses');

// ---------- 4. ANCHOR-UNKNOWN has a deadline ----------
function standing({ anchored, enrolledAt, now, unknownDeadlineMs }) {
  if (anchored) return 'ANCHORED';
  return now - enrolledAt <= unknownDeadlineMs ? 'ANCHOR-UNKNOWN' : 'PROVISIONAL';
}
ok(standing({ anchored: false, enrolledAt: 0, now: 1000, unknownDeadlineMs: 5000 }) === 'ANCHOR-UNKNOWN',
  'young unanchored record stands ANCHOR-UNKNOWN inside its deadline');
ok(standing({ anchored: false, enrolledAt: 0, now: 6000, unknownDeadlineMs: 5000 }) === 'PROVISIONAL',
  '(4) ANCHOR-UNKNOWN past its deadline downgrades to PROVISIONAL — no permanent amnesty');

// ---------- 5. Sunset PROVISIONAL needs a witnessed epoch ----------
function provisionalOk({ claimedEpoch, beaconWitnessedEpoch, sunsetEpoch }) {
  // The record's own claimed epoch is not evidence. Only a beacon-witnessed
  // enrollment epoch at or before the sunset earns provisional standing.
  return typeof beaconWitnessedEpoch === 'number' && beaconWitnessedEpoch <= sunsetEpoch;
}
ok(provisionalOk({ claimedEpoch: 3, beaconWitnessedEpoch: 3, sunsetEpoch: 5 }),
  'classical-only record with beacon-witnessed pre-sunset epoch stands PROVISIONAL');
refuses(() => provisionalOk({ claimedEpoch: 3, beaconWitnessedEpoch: null, sunsetEpoch: 5 }),
  '(5) self-claimed pre-sunset epoch without beacon witness refuses PROVISIONAL');
refuses(() => provisionalOk({ claimedEpoch: 3, beaconWitnessedEpoch: 9, sunsetEpoch: 5 }),
  '(5) beacon-witnessed epoch after the sunset refuses, whatever the record claims');

// ---------- 6. Verifier release: hybrid-signed, hash anchored ----------
const relEd = crypto.generateKeyPairSync('ed25519');
const relPq = crypto.generateKeyPairSync('ml-dsa-65');
function releaseOk(release, anchoredHash) {
  if (!release || !Array.isArray(release.signatures)) return false;
  const algs = release.signatures.map((s) => s.alg).sort();
  if (JSON.stringify(algs) !== JSON.stringify(['ed25519', 'ml-dsa-65'])) return false;
  if (b64(sha256(release.binary)) !== anchoredHash) return false;
  const bytes = frame('agentnet/verifier-release/v1', [anchoredHash, release.version]);
  const pubs = { ed25519: relEd.publicKey, 'ml-dsa-65': relPq.publicKey };
  return release.signatures.every(({ alg, signature }) => {
    try { return crypto.verify(null, bytes, pubs[alg], Buffer.from(signature, 'base64url')); }
    catch { return false; }
  });
}
const binary = Buffer.from('throwaway-verifier-binary');
const relHash = b64(sha256(binary));
const relBytes = frame('agentnet/verifier-release/v1', [relHash, 'v1']);
const release = { binary, version: 'v1', signatures: [
  { alg: 'ed25519', signature: b64(crypto.sign(null, relBytes, relEd.privateKey)) },
  { alg: 'ml-dsa-65', signature: b64(crypto.sign(null, relBytes, relPq.privateKey)) },
]};
ok(releaseOk(release, relHash), 'hybrid-signed verifier release with anchored hash verifies');
refuses(() => releaseOk({ ...release, signatures: [release.signatures[0]] }, relHash),
  '(6) classical-only verifier update path refuses — the ladder has no classical top step');
refuses(() => releaseOk(release, b64(sha256('different-binary'))),
  '(6) release whose hash is not the anchored hash refuses');

console.log(`\n${pass}/${pass + fail} pass · throwaway keys only · realIdentityTouched=false`);
process.exit(fail ? 1 : 0);
