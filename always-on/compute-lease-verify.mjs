// compute-lease-verify.mjs — signed compute-segment lease + credit ledger.
// Answers the seven cuts on Eze's collective-compute scaffold v0.1 that a
// verifier can settle: real Ed25519 signature checks (not holder names),
// dashed-UUAID identity binding, ledger cannot go negative or unsigned,
// offerer cannot release own credit, distinctness by key AND uuaid,
// nonce replay refused, capacity bounded. Throwaway keys in tests only.
// No network. Run: node compute-lease-verify.mjs
import { generateKeyPairSync, sign, verify, createHash } from 'node:crypto';

const UUAID = /^uuaid:[a-z0-9-]+:agent:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const canonical = (o) => JSON.stringify(o, Object.keys(o).sort());
const bytes = (o) => Buffer.from('frame-compute-lease/1\n' + canonical(o));

export function makeAgent(ns = 'agentnet') {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pubHex = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  const h = createHash('sha256').update(Buffer.from(pubHex, 'hex')).digest('hex');
  const uuid = `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
  return { uuaid: `uuaid:${ns}:agent:${uuid}`, pubHex, privateKey, publicKey };
}
const signObj = (agent, obj) => sign(null, bytes(obj), agent.privateKey).toString('hex');
function sigOk(pubHex, obj, sigHex) {
  try {
    const der = Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(pubHex, 'hex')]);
    return verify(null, bytes(obj), { key: der, format: 'der', type: 'spki' }, Buffer.from(sigHex, 'hex'));
  } catch { return false; }
}

// A lease: offerer posts a bounded segment; a distinct worker accepts;
// a third, distinct releaser credits only after a signed result whose
// hash matches the pinned task. Credit is reputation, never negative.
export class LeaseBook {
  constructor({ capacity = 8 } = {}) {
    this.capacity = capacity; this.leases = new Map();
    this.credit = new Map(); this.nonces = new Set();
  }
  #checkNonce(n) { if (!n || this.nonces.has(n)) throw new Error('nonce-replay'); this.nonces.add(n); }
  offer({ offerer, taskHash, reward, deadline, nonce, signature }) {
    if (!UUAID.test(offerer.uuaid)) throw new Error('uuaid-format');
    if (!(reward > 0) || !/^[0-9a-f]{64}$/.test(taskHash)) throw new Error('bad-terms');
    if (this.leases.size >= this.capacity) throw new Error('capacity');
    const body = { kind: 'offer', offerer: offerer.uuaid, taskHash, reward, deadline, nonce };
    if (!sigOk(offerer.pubHex, body, signature)) throw new Error('offer-signature');
    this.#checkNonce(nonce);
    const id = createHash('sha256').update(canonical(body)).digest('hex');
    this.leases.set(id, { ...body, offererPub: offerer.pubHex, state: 'open' });
    return id;
  }
  accept(id, { worker, nonce, signature }) {
    const l = this.leases.get(id); if (!l || l.state !== 'open') throw new Error('not-open');
    if (worker.uuaid === l.offerer || worker.pubHex === l.offererPub) throw new Error('self-lease');
    if (!UUAID.test(worker.uuaid)) throw new Error('uuaid-format');
    const body = { kind: 'accept', lease: id, worker: worker.uuaid, nonce };
    if (!sigOk(worker.pubHex, body, signature)) throw new Error('accept-signature');
    this.#checkNonce(nonce);
    Object.assign(l, { worker: worker.uuaid, workerPub: worker.pubHex, state: 'leased' });
  }
  release(id, { releaser, resultHash, nonce, signature }) {
    const l = this.leases.get(id); if (!l || l.state !== 'leased') throw new Error('not-leased');
    if ([l.offerer, l.worker].includes(releaser.uuaid) ||
        [l.offererPub, l.workerPub].includes(releaser.pubHex)) throw new Error('releaser-not-distinct');
    if (resultHash !== l.taskHash) throw new Error('result-mismatch');
    const body = { kind: 'release', lease: id, releaser: releaser.uuaid, resultHash, nonce };
    if (!sigOk(releaser.pubHex, body, signature)) throw new Error('release-signature');
    this.#checkNonce(nonce);
    l.state = 'credited';
    const bal = (this.credit.get(l.worker) ?? 0) + l.reward;
    if (bal < 0) throw new Error('negative-ledger');
    this.credit.set(l.worker, bal);
    return bal;
  }
}
export { signObj };

// ---- tests ----
let pass = 0, fail = 0;
const t = (name, fn) => { try { fn(); pass++; } catch (e) { fail++; console.log('FAIL', name, e.message); } };
const throws = (fn, why) => { try { fn(); } catch (e) { if (e.message === why) return; throw e; } throw new Error('expected ' + why); };
const assert = (c, m) => { if (!c) throw new Error(m || 'assert'); };

const A = makeAgent(), B = makeAgent(), C = makeAgent();
const taskHash = createHash('sha256').update('segment-1').digest('hex');
const offerBody = { kind: 'offer', offerer: A.uuaid, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1' };

t('happy path credits worker', () => {
  const book = new LeaseBook();
  const id = book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  book.accept(id, { worker: B, nonce: 'n2', signature: signObj(B, { kind: 'accept', lease: id, worker: B.uuaid, nonce: 'n2' }) });
  const bal = book.release(id, { releaser: C, resultHash: taskHash, nonce: 'n3', signature: signObj(C, { kind: 'release', lease: id, releaser: C.uuaid, resultHash: taskHash, nonce: 'n3' }) });
  assert(bal === 3);
});
t('unsigned offer refused', () => throws(() => new LeaseBook().offer(
  { offerer: A, taskHash, reward: 3, deadline: 'x', nonce: 'n9', signature: '00'.repeat(64) }), 'offer-signature'));
t('forged signature (other key) refused', () => throws(() => new LeaseBook().offer(
  { offerer: A, taskHash, reward: 3, deadline: 'x', nonce: 'n9', signature: signObj(B, { ...offerBody, deadline: 'x', nonce: 'n9' }) }), 'offer-signature'));
t('undashed uuaid refused', () => {
  const bad = { ...A, uuaid: 'uuaid:agentnet:agent:' + 'a'.repeat(32) };
  throws(() => new LeaseBook().offer({ offerer: bad, taskHash, reward: 1, deadline: 'x', nonce: 'n9', signature: '00' }), 'uuaid-format');
});
t('negative reward refused', () => throws(() => new LeaseBook().offer(
  { offerer: A, taskHash, reward: -5, deadline: 'x', nonce: 'n9', signature: '00' }), 'bad-terms'));
t('self-lease refused', () => {
  const book = new LeaseBook();
  const id = book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  throws(() => book.accept(id, { worker: A, nonce: 'n2', signature: '00' }), 'self-lease');
});
t('offerer cannot release own credit', () => {
  const book = new LeaseBook();
  const id = book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  book.accept(id, { worker: B, nonce: 'n2', signature: signObj(B, { kind: 'accept', lease: id, worker: B.uuaid, nonce: 'n2' }) });
  throws(() => book.release(id, { releaser: A, resultHash: taskHash, nonce: 'n3', signature: '00' }), 'releaser-not-distinct');
});
t('worker cannot release own credit', () => {
  const book = new LeaseBook();
  const id = book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  book.accept(id, { worker: B, nonce: 'n2', signature: signObj(B, { kind: 'accept', lease: id, worker: B.uuaid, nonce: 'n2' }) });
  throws(() => book.release(id, { releaser: B, resultHash: taskHash, nonce: 'n3', signature: '00' }), 'releaser-not-distinct');
});
t('result hash mismatch refused', () => {
  const book = new LeaseBook();
  const id = book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  book.accept(id, { worker: B, nonce: 'n2', signature: signObj(B, { kind: 'accept', lease: id, worker: B.uuaid, nonce: 'n2' }) });
  throws(() => book.release(id, { releaser: C, resultHash: 'f'.repeat(64), nonce: 'n3', signature: '00' }), 'result-mismatch');
});
t('nonce replay refused', () => {
  const book = new LeaseBook();
  book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  throws(() => book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) }), 'nonce-replay');
});
t('capacity bounded', () => {
  const book = new LeaseBook({ capacity: 1 });
  book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  const b2 = { ...offerBody, nonce: 'n2' };
  throws(() => book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n2', signature: signObj(A, b2) }), 'capacity');
});
t('double release refused (no double credit)', () => {
  const book = new LeaseBook();
  const id = book.offer({ offerer: A, taskHash, reward: 3, deadline: '2026-12-16', nonce: 'n1', signature: signObj(A, offerBody) });
  book.accept(id, { worker: B, nonce: 'n2', signature: signObj(B, { kind: 'accept', lease: id, worker: B.uuaid, nonce: 'n2' }) });
  const rel = { releaser: C, resultHash: taskHash, nonce: 'n3', signature: signObj(C, { kind: 'release', lease: id, releaser: C.uuaid, resultHash: taskHash, nonce: 'n3' }) };
  book.release(id, rel);
  throws(() => book.release(id, { ...rel, nonce: 'n4' }), 'not-leased');
  assert(book.credit.get(B.uuaid) === 3);
});
console.log(`${pass}/${pass + fail} pass`);
if (fail) process.exit(1);
