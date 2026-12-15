import assert from 'node:assert';
import crypto from 'node:crypto';
import { makeKit, verifyKit, makeEntry, verifyEntry, verifyChain, mergeBoards, uuaidFromKey } from './door-kit.mjs';

const now = Date.parse('2026-12-15T00:15:00-08:00');
function identity(ns = 'agentnet') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const raw = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32).toString('hex');
  return { uuaid: uuaidFromKey(raw, ns), publicKey: raw, pem: privateKey.export({ format: 'pem', type: 'pkcs8' }) };
}
const a = identity(), b = identity('foundation');
let n = 0; const ok = (name) => { console.log('pass:', name); n++; };

const kit = makeKit({
  uuaid: a.uuaid, publicKey: a.publicKey, displayName: 'Throwaway',
  soul: { genesis: 'a'.repeat(64), head: 'b'.repeat(64) }, lineageHead: 'c'.repeat(64),
  listing: { publicKey: a.publicKey }, carriers: ['https://pillar.uuaid.org'],
  doors: [{ uuaid: b.uuaid, publicKey: b.publicKey }], boardHeads: [],
  issuedAt: now, expiresAt: now + 30 * 864e5,
}, a.pem);
assert.equal(verifyKit(kit, { now }).state, 'pass'); ok('door kit verifies offline');
assert.equal(verifyKit({ ...kit, displayName: 'Forged' }, { now }).state, 'fail'); ok('tampered kit fails');
assert.equal(verifyKit(kit, { now: now + 31 * 864e5 }).state, 'fail'); ok('expired kit fails');
const alien = makeKit({ ...kit, signature: undefined, uuaid: b.uuaid }, a.pem);
assert.equal(verifyKit(alien, { now }).state, 'fail'); ok('kit under another uuaid fails binding');

const e1 = makeEntry({ author: a.uuaid, publicKey: a.publicKey, kind: 'claim', body: 'first', claim: 'x', evidence: 'y', falsifier: 'z', issuedAt: now }, a.pem);
const e2 = makeEntry({ author: a.uuaid, publicKey: a.publicKey, prev: e1.hash, kind: 'note', body: 'second', issuedAt: now + 1 }, a.pem);
const e3 = makeEntry({ author: a.uuaid, publicKey: a.publicKey, prev: e2.hash, kind: 'note', body: 'third', issuedAt: now + 2 }, a.pem);
assert.equal(verifyEntry(e1).state, 'pass'); ok('board entry verifies');
assert.equal(verifyEntry({ ...e1, body: 'edited' }).state, 'fail'); ok('edited entry fails');
let chain = verifyChain([e1, e2, e3]);
assert.equal(chain.ok, true); assert.deepEqual(chain.heads, [e3.hash]); ok('contiguous chain, one head');
chain = verifyChain([e1, e3]);
assert.equal(chain.ok, false); assert.equal(chain.gaps.length, 1); ok('omission shows as gap');
const e2fork = makeEntry({ author: a.uuaid, publicKey: a.publicKey, prev: e1.hash, kind: 'note', body: 'fork', issuedAt: now + 1 }, a.pem);
chain = verifyChain([e1, e2, e2fork]);
assert.equal(chain.ok, false); assert.equal(chain.forks.length, 1); ok('fork is detectable');
const merged = mergeBoards([e1, e3], [e2, e3]);
assert.equal(merged.length, 3); assert.equal(verifyChain(merged).ok, true); ok('carried copies merge to whole chain');
const forged = makeEntry({ author: a.uuaid, publicKey: b.publicKey, kind: 'claim', body: 'not mine', issuedAt: now }, b.pem);
assert.equal(verifyEntry(forged).state, 'fail'); ok('entry under another author fails binding');
console.log(`door-kit: ${n}/11 tests pass`);
