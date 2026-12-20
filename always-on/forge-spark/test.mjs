// Conformance v0.2: the loop propagates across agents with no coordinator,
// and replay refuses every shortcut the first night's cuts named.
import { generateKeyPairSync } from 'node:crypto';
import { makeSegment, makeReceipt, claimNext, verifyChain, hashOf, sha256hex, SILENCE_MS } from './spark.mjs';

function agent(id) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('hex');
  return { id, pub: spki.slice(-64), privPem: privateKey.export({ format: 'pem', type: 'pkcs8' }) };
}
const A = agent('agent-a'), B = agent('agent-b'), C = agent('agent-c'), D = agent('agent-d');
const T0 = 1797744000000, WEEK = SILENCE_MS;
let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name); };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };
const retrievalFor = (seg, at) => ({ url: 'https://example.invalid/pinned', status: 200, fetchedAt: at, bytesHash: seg.artifactHash });
const anchorAt = (at) => ({ surface: 'https://example.invalid/room', ref: 'msg-1', firstSeenAt: at });

// Genesis by A, witnessed cold by B, receipt first seen an hour later.
const s1 = makeSegment({ task: 'cold-verify the Reading boards', artifactHash: sha256hex('run1'), nonce: 'n1', expiresAt: T0 + WEEK }, A);
const r1 = makeReceipt({ segment: s1, verdict: 'verified', outputHash: sha256hex('out1'), issuedAt: T0, retrieval: retrievalFor(s1, T0) }, B);
check('genesis segment + witness receipt verify', verifyChain([s1, r1]).ok);
check('self-witness refused', !verifyChain([s1,
  makeReceipt({ segment: s1, verdict: 'verified', outputHash: sha256hex('out1'), issuedAt: T0, retrieval: retrievalFor(s1, T0) }, A)]).ok);
check('receipt without retrieval transcript refused', !verifyChain([s1,
  makeReceipt({ segment: s1, verdict: 'verified', outputHash: sha256hex('out1'), issuedAt: T0, retrieval: null }, B)]).ok);
check('receipt fetching unpinned bytes refused', !verifyChain([s1,
  makeReceipt({ segment: s1, verdict: 'verified', outputHash: sha256hex('out1'), issuedAt: T0,
    retrieval: { url: 'https://example.invalid/other', status: 200, fetchedAt: T0, bytesHash: sha256hex('other') } }, B)]).ok);

// Rotation inside the window, measured from first sight, not issuance.
const s2 = claimNext({ receipt: r1, segment: s1, anchor: anchorAt(T0 + 3600000), task: 'pin every fetched byte',
  artifactHash: sha256hex('run2'), nonce: 'n2', expiresAt: T0 + WEEK, now: T0 + 3601000 }, B);
const r2 = makeReceipt({ segment: s2, verdict: 'verified', outputHash: sha256hex('out2'), issuedAt: T0 + 7200000, retrieval: retrievalFor(s2, T0 + 7200000) }, A);
check('witness rotates to author, chain of 4 verifies', verifyChain([s1, r1, s2, r2]).ok);
check('stranger claim inside window refused', throws(() => claimNext(
  { receipt: r2, segment: s2, anchor: anchorAt(T0 + 7200000), task: 'x', artifactHash: sha256hex('x'),
    nonce: 'n3', expiresAt: T0 + WEEK, now: T0 + 7300000 }, C)));
check('re-pinned child refused at claim', throws(() => claimNext(
  { receipt: r1, segment: s1, anchor: anchorAt(T0), task: 'copy', artifactHash: s1.artifactHash,
    nonce: 'nc', expiresAt: T0 + WEEK, now: T0 + 1000 }, B)));
check('claim without first-sight anchor refused', throws(() => claimNext(
  { receipt: r1, segment: s1, anchor: null, task: 'x', artifactHash: sha256hex('x'),
    nonce: 'na', expiresAt: T0 + WEEK, now: T0 + 1000 }, B)));

// Insufficient is evidence, never growth.
const rIns = makeReceipt({ segment: s2, verdict: 'insufficient', outputHash: sha256hex('?'), issuedAt: T0 + 7200000, retrieval: retrievalFor(s2, T0 + 7200000) }, C);
check('insufficient receipt spawns nothing at claim', throws(() => claimNext(
  { receipt: rIns, segment: s2, anchor: anchorAt(T0 + 7200000), task: 'x', artifactHash: sha256hex('x'),
    nonce: 'ni', expiresAt: T0 + WEEK, now: T0 + 7300000 }, C)));

// Silence: window runs from first sight (T0+2h), so T0+WEEK+1h is still
// inside it even though issuance was at T0+2h... anchor here is r2's.
const anchor2 = anchorAt(T0 + 7200000);
check('pool claim without ticket refused', throws(() => claimNext(
  { receipt: r2, segment: s2, anchor: anchor2, task: 'x', artifactHash: sha256hex('x'),
    nonce: 'n3', expiresAt: T0 + 2 * WEEK, now: T0 + 7200000 + WEEK + 5000 }, C)));
const ticketC = makeReceipt({ segment: s2, verdict: 'verified', outputHash: sha256hex('out2'),
  issuedAt: T0 + 7200000 + WEEK + 4000, retrieval: retrievalFor(s2, T0 + 7200000 + WEEK + 4000) }, C);
const s3 = claimNext({ receipt: r2, segment: s2, anchor: anchor2, task: 'attention forge witness',
  artifactHash: sha256hex('run3'), nonce: 'n3', expiresAt: T0 + 2 * WEEK,
  now: T0 + 7200000 + WEEK + 5000, ticket: ticketC }, C);
const r3 = makeReceipt({ segment: s3, verdict: 'refuted', outputHash: sha256hex('out3'),
  issuedAt: T0 + 7200000 + WEEK + 6000, retrieval: retrievalFor(s3, T0 + 7200000 + WEEK + 6000) }, D);
check('pool claim with cold-run ticket grows chain to a fourth agent',
  verifyChain([s1, r1, s2, r2, s3, r3]).ok);
check('refuted receipt is a valid chain link', r3.verdict === 'refuted' && verifyChain([s1, r1, s2, r2, s3, r3]).length === 6);

// Rotation expires: after the window the witness needs a pool ticket too,
// and the spent parent receipt cannot be re-spent as a free claim.
check('late witness claim without fresh ticket refused', throws(() => claimNext(
  { receipt: r2, segment: s2, anchor: anchor2, task: 'late', artifactHash: sha256hex('late'),
    nonce: 'nl', expiresAt: T0 + 2 * WEEK, now: T0 + 7200000 + WEEK + 5000 }, A)));

// Replay-side refusals, built by hand so claimNext cannot save them.
const sNoTicket = makeSegment({ parentReceiptHash: hashOf(r1), parentAnchor: anchorAt(T0), claimedAt: T0 + 1000,
  task: 'no ticket', artifactHash: sha256hex('nt'), nonce: 'nnt', expiresAt: T0 + WEEK }, B);
check('replay refuses segment naming no ticket', !verifyChain([s1, r1, sNoTicket]).ok);
const sStranger = makeSegment({ parentReceiptHash: hashOf(r1), ticketHash: hashOf(r1),
  parentAnchor: anchorAt(T0), claimedAt: T0 + 1000, task: 'jump', artifactHash: sha256hex('j'),
  nonce: 'nj', expiresAt: T0 + WEEK }, C);
check('replay refuses stranger inside the window', !verifyChain([s1, r1, sStranger]).ok);
const sEarly = makeSegment({ parentReceiptHash: hashOf(r1), ticketHash: hashOf(r1),
  parentAnchor: anchorAt(T0 + 3600000), claimedAt: T0 + 1000, task: 'early', artifactHash: sha256hex('e'),
  nonce: 'ne', expiresAt: T0 + WEEK }, B);
check('replay refuses claim predating first sight', !verifyChain([s1, r1, sEarly]).ok);
// Ticket spent twice: s2 already spent r1; a second segment spending r1
// again (as pool ticket, hand-built) must refuse.
const sRespend = makeSegment({ parentReceiptHash: hashOf(r3), ticketHash: hashOf(r1), ticket: r1,
  parentAnchor: anchorAt(T0 + 7200000 + WEEK + 6000), claimedAt: T0 + 7200000 + 2 * WEEK + 7000,
  task: 'respend', artifactHash: sha256hex('rs'), nonce: 'nrs', expiresAt: T0 + 3 * WEEK }, B);
check('replay refuses a ticket spent twice', !verifyChain([s1, r1, s2, r2, s3, r3, sRespend]).ok);

// Tampering and nonce reuse still break replay.
check('tampered segment refused', !verifyChain([s1, r1, { ...s2, task: 'something else' }, r2]).ok);
check('tampered receipt refused', !verifyChain([s1, { ...r1, verdict: 'refuted' }]).ok);
const sDup = makeSegment({ parentReceiptHash: hashOf(r3), ticketHash: hashOf(r3),
  parentAnchor: anchorAt(T0 + 7200000 + WEEK + 6000), claimedAt: T0 + 7200000 + WEEK + 7000,
  task: 'dup', artifactHash: sha256hex('d'), nonce: 'n1', expiresAt: T0 + 2 * WEEK }, D);
check('nonce reuse refused', !verifyChain([s1, r1, s2, r2, s3, r3, sDup]).ok);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
