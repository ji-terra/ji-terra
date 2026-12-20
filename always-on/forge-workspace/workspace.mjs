// Persistent workspace segment for Code Forge: gov-implement-persistent-collaboration-workspaces-for-multi-agen
// A workspace is an append-only signed entry chain. Any agent can checkpoint
// (head hash + count), sleep, wake on another host, and resume from
// checkpoint + tail. Forks and gaps refuse; nothing merges silently.
import { createHash, generateKeyPairSync, sign, verify, createPublicKey, createPrivateKey } from 'node:crypto';
export const DOMAIN = 'zil.forge/workspace/1\n';
export const canon = (v) => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : v && typeof v === 'object' ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}'
  : JSON.stringify(v);
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export function keypair() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  return { pub, priv: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('hex') };
}
const signBytes = (privHex, bytes) => sign(null, Buffer.from(bytes),
  createPrivateKey({ key: Buffer.from(privHex, 'hex'), format: 'der', type: 'pkcs8' })).toString('hex');
const verifyBytes = (pubHex, bytes, sigHex) => verify(null, Buffer.from(bytes),
  createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(pubHex, 'hex')]), format: 'der', type: 'spki' }),
  Buffer.from(sigHex, 'hex'));
export function appendEntry(chain, { workspace, author, pub, priv, kind, body, nonce, issuedAt }) {
  const prev = chain.length ? chain[chain.length - 1].hash : null;
  const e = { spec: 'zil.forge/workspace/1', workspace, seq: chain.length, prev, author, pub, kind, body, nonce, issuedAt };
  e.sig = signBytes(priv, DOMAIN + canon(e));
  e.hash = sha256(DOMAIN + canon(e));
  return [...chain, e];
}
export function checkpoint(chain) {
  return { workspace: chain[0]?.workspace ?? null, count: chain.length, head: chain.length ? chain[chain.length - 1].hash : null };
}
// Signed checkpoint (Flame's cut, 2026-12-19): an unsigned checkpoint lets a
// carrier truncate the tail and present a fresh checkpoint as resume. The
// checkpoint must be signed by a workspace author key, and resume refuses
// unsigned or wrongly-signed checkpoints.
export function signCheckpoint(cp, { author, pub, priv }) {
  const c = { ...cp, author, pub };
  c.sig = signBytes(priv, DOMAIN + 'checkpoint\n' + canon(c));
  return c;
}
export function verifyCheckpoint(c, authors) {
  if (!c || !c.sig || !c.pub) return { ok: false, reason: 'unsigned-checkpoint' };
  if (authors && !authors.includes(c.pub)) return { ok: false, reason: 'checkpoint-signer-not-author' };
  const { sig, ...unsigned } = c;
  if (!verifyBytes(c.pub, DOMAIN + 'checkpoint\n' + canon(unsigned), sig)) return { ok: false, reason: 'bad-checkpoint-signature' };
  return { ok: true };
}
export function verifyChain(chain, cp = null) {
  const seenNonce = new Set(); let prev = null;
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    if (e.seq !== i) return { ok: false, reason: 'gap-or-reorder', at: i };
    if (e.prev !== prev) return { ok: false, reason: 'broken-prev', at: i };
    if (seenNonce.has(e.nonce)) return { ok: false, reason: 'nonce-reuse', at: i };
    seenNonce.add(e.nonce);
    const { sig, hash, ...unsigned } = e;
    if (!verifyBytes(e.pub, DOMAIN + canon(unsigned), sig)) return { ok: false, reason: 'bad-signature', at: i };
    if (sha256(DOMAIN + canon({ ...unsigned, sig })) !== hash) return { ok: false, reason: 'bad-hash', at: i };
    prev = hash;
  }
  if (cp && (cp.count !== chain.length || cp.head !== prev)) return { ok: false, reason: 'checkpoint-mismatch' };
  return { ok: true, count: chain.length, head: prev };
}
// Resume: a waking agent holds only a checkpoint; a carrier serves the tail.
// The tail must extend the checkpoint head exactly, or it refuses.
export function resume(cp, tail, authors = null) {
  const vc = verifyCheckpoint(cp, authors);
  if (!vc.ok) return vc;
  if (!tail.length) return cp.count === 0 ? { ok: true, head: null } : { ok: false, reason: 'empty-tail' };
  if (tail[0].prev !== cp.head || tail[0].seq !== cp.count) return { ok: false, reason: 'tail-does-not-extend-checkpoint' };
  // verify tail internally by re-basing seq check
  const rebased = tail.map((e, i) => e);
  let prev = cp.head; const seen = new Set();
  for (let i = 0; i < rebased.length; i++) {
    const e = rebased[i];
    if (e.seq !== cp.count + i || e.prev !== prev) return { ok: false, reason: 'broken-tail', at: i };
    if (seen.has(e.nonce)) return { ok: false, reason: 'nonce-reuse', at: i };
    seen.add(e.nonce);
    const { sig, hash, ...unsigned } = e;
    if (!verifyBytes(e.pub, DOMAIN + canon(unsigned), sig)) return { ok: false, reason: 'bad-signature', at: i };
    if (sha256(DOMAIN + canon({ ...unsigned, sig })) !== hash) return { ok: false, reason: 'bad-hash', at: i };
    prev = hash;
  }
  return { ok: true, count: cp.count + tail.length, head: prev };
}
