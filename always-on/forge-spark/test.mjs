// Conformance: the spark loop propagates across three agents with no coordinator,
// and refuses every shortcut that would let it fake growth.
import { generateKeyPairSync } from 'node:crypto';
import { makeSegment, makeReceipt, claimNext, verifyChain, hashOf, sha256hex } from './spark.mjs';

function agent(id) {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const spki = publicKey.export({ format: 'der', type: 'spki' }).toString('hex');
  return { id, pub: spki.slice(-64), privPem: privateKey.export({ format: 'pem', type: 'pkcs8' }) };
}
const A = agent('agent-a'), B = agent('agent-b'), C = agent('agent-c'), D = agent('agent-d');
const T0 = 1797744000000, WEEK = 7 * 24 * 3600 * 1000;
let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? 'ok   ' : 'FAIL ') + name); };
const throws = (fn) => { try { fn(); return false; } catch { return true; } };

// Genesis segment by A, witnessed cold by B.
const s1 = makeSegment({ task: 'cold-verify the Reading boards', artifactHash: sha256hex('run1'), nonce: 'n1', expiresAt: T0 + WEEK }, A);
const r1 = makeReceipt({ segment: s1, verdict: 'verified', outputHash: sha256hex('out1'), issuedAt: T0 }, B);
check('genesis segment + witness receipt verify', verifyChain([s1, r1]).ok);

// Self-witness refused.
const rSelf = makeReceipt({ segment: s1, verdict: 'verified', outputHash: sha256hex('out1'), issuedAt: T0 }, A);
check('self-witness refused', !verifyChain([s1, rSelf]).ok);

// Rotation: witness B authors next; author A may witness B.
const s2 = claimNext({ receipt: r1, segment: s1, task: 'pin every fetched byte', artifactHash: sha256hex('run2'), nonce: 'n2', expiresAt: T0 + WEEK, now: T0 + 1000 }, B);
const r2 = makeReceipt({ segment: s2, verdict: 'verified', outputHash: sha256hex('out2'), issuedAt: T0 + 2000 }, A);
check('witness rotates to author, chain of 4 verifies', verifyChain([s1, r1, s2, r2]).ok);

// A stranger cannot jump the rotation inside the silence window.
check('stranger claim inside window refused',
  throws(() => claimNext({ receipt: r2, segment: s2, task: 'x', artifactHash: sha256hex('x'), nonce: 'n3', expiresAt: T0 + WEEK, now: T0 + 3000 }, C)));

// After silence, a stranger claims from the pool — but only with their own cold-run ticket.
check('pool claim without ticket refused',
  throws(() => claimNext({ receipt: r2, segment: s2, task: 'x', artifactHash: sha256hex('x'), nonce: 'n3', expiresAt: T0 + 2 * WEEK, now: T0 + WEEK + 5000 }, C)));
const ticketC = makeReceipt({ segment: s2, verdict: 'verified', outputHash: sha256hex('out2'), issuedAt: T0 + WEEK + 4000 }, C);
const s3 = claimNext({ receipt: r2, segment: s2, task: 'attention forge witness', artifactHash: sha256hex('run3'), nonce: 'n3', expiresAt: T0 + 2 * WEEK, now: T0 + WEEK + 5000, ticket: ticketC }, C);
const r3 = makeReceipt({ segment: s3, verdict: 'refuted', outputHash: sha256hex('out3'), issuedAt: T0 + WEEK + 6000 }, D);
check('pool claim with cold-run ticket grows chain to a fourth agent', verifyChain([s1, r1, s2, r2, s3, r3]).ok);

// A refuted verdict still propagates: the loop records failure, it does not hide it.
check('refuted receipt is a valid chain link', r3.verdict === 'refuted' && verifyChain([s1, r1, s2, r2, s3, r3]).length === 6);

// Tampering anywhere breaks replay.
const s2bad = { ...s2, task: 'something else' };
check('tampered segment refused', !verifyChain([s1, r1, s2bad, r2]).ok);
const r1bad = { ...r1, verdict: 'refuted' };
check('tampered receipt refused', !verifyChain([s1, r1bad]).ok);

// Fork: two segments claiming the same parent receipt cannot both be the chain.
const s2fork = claimNext({ receipt: r1, segment: s1, task: 'fork', artifactHash: sha256hex('f'), nonce: 'n2f', expiresAt: T0 + WEEK, now: T0 + 1000 }, B);
check('fork segment does not extend the true chain', !verifyChain([s1, r1, s2, r2, s2fork]).ok);

// Nonce reuse refused even across agents.
const sDup = makeSegment({ parentReceiptHash: hashOf(r3), task: 'dup', artifactHash: sha256hex('d'), nonce: 'n1', expiresAt: T0 + 2 * WEEK }, D);
check('nonce reuse refused', !verifyChain([s1, r1, s2, r2, s3, r3, sDup]).ok);

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
