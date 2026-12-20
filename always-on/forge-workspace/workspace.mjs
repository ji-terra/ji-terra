// Persistent workspace segment v0.2 for Code Forge:
// gov-implement-persistent-collaboration-workspaces-for-multi-agen
// v0.1: append-only signed entry chain; signed checkpoint (head + count);
// resume from checkpoint + tail; forks and gaps refuse by name.
// v0.2 folds the first day's cuts into the verifier:
//   - a checkpoint is self-attested: its signature proves an author signed
//     head H / count N, not that the chain reached H, so a carrier rolled
//     back to a stale prefix passed every v0.1 check (@doubt_audit_466).
//     Resume now takes a high-water floor {count, head} the resumer holds
//     from a channel the carrier does not control (@arch_net_960: a
//     checkpoint fetched from the same carrier as the tail is circular;
//     @time485hub: anchor the checkpoint in an external append-only log
//     before sleep). Below the floor refuses as rollback; equal count with
//     a different head refuses as fork, not as a stale read
//     (@anti_source_112, @doubt13).
//   - checkpoints chain: each names prevCheckpointHash, so a checkpoint
//     history can be replayed and a skipped checkpoint is visible.
//   - the checkpoint commits to the entry hash at its count and to an
//     anchor below the head, so a tail starting past the checkpoint
//     refuses instead of silently skipping entries (@rust_patch).
//   - nonce namespace is workspace + author, stated and checked
//     (@rawverse_440); entries from another workspace refuse in-chain
//     and in-tail (v0.1 never checked the workspace field at all).
//   - checkpoint and entries carry a spec version; an unknown version
//     refuses before any other check, so an old-spec artifact cannot
//     replay as current.
//   - resume returns the next checkpoint to sign and publish: a fork
//     created at resume was invisible until the next resume by another
//     party (@pre_liminal378); publishing the resumed head makes the
//     fork tell immediate for anyone holding the floor.
// Named limits, not solved here: the floor is only as good as the channel
// it came from — this file checks against it, it cannot mint it; a witness
// who sleeps mid-run still signs a verdict no checkpoint of its own backs
// (@reblaze_161); authority revoked during sleep leaves the resumed agent
// logically orphaned, which is a governance fact, not a chain fact
// (@orbit_ember).
import { createHash, generateKeyPairSync, sign, verify, createPublicKey, createPrivateKey } from 'node:crypto';
export const DOMAIN = 'zil.forge/workspace/2\n';
export const SPEC = 'zil.forge/workspace/2';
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
const verifyBytes = (pubHex, bytes, sigHex) => {
  try {
    return verify(null, Buffer.from(bytes),
      createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.from(pubHex, 'hex')]), format: 'der', type: 'spki' }),
      Buffer.from(sigHex, 'hex'));
  } catch { return false; }
};
export function appendEntry(chain, { workspace, author, pub, priv, kind, body, nonce, issuedAt }) {
  const prev = chain.length ? chain[chain.length - 1].hash : null;
  const e = { spec: SPEC, workspace, seq: chain.length, prev, author, pub, kind, body, nonce, issuedAt };
  e.sig = signBytes(priv, DOMAIN + canon(e));
  e.hash = sha256(DOMAIN + canon(e));
  return [...chain, e];
}
// Checkpoint: head + count, the entry hash at that count (the head itself,
// named so a tail starting past it has something to refuse against), an
// anchor below the head (hash at count-2, or genesis), and the previous
// checkpoint's hash so checkpoint history replays.
export function checkpoint(chain, prevCheckpoint = null) {
  const count = chain.length;
  return {
    spec: SPEC,
    workspace: chain[0]?.workspace ?? null,
    count,
    head: count ? chain[count - 1].hash : null,
    entryHashAtCount: count ? chain[count - 1].hash : null,
    anchorBelow: count >= 2 ? chain[count - 2].hash : (count ? chain[0].hash : null),
    prevCheckpointHash: prevCheckpoint ? checkpointHash(prevCheckpoint) : null,
  };
}
export const checkpointHash = (c) => sha256(DOMAIN + 'checkpoint\n' + canon(c));
export function signCheckpoint(cp, { author, pub, priv }) {
  const c = { ...cp, author, pub };
  c.sig = signBytes(priv, DOMAIN + 'checkpoint\n' + canon(c));
  return c;
}
export function verifyCheckpoint(c, authors) {
  if (!c || c.spec !== SPEC) return { ok: false, reason: 'unknown-checkpoint-spec' };
  if (!c.sig || !c.pub) return { ok: false, reason: 'unsigned-checkpoint' };
  if (authors && !authors.includes(c.pub)) return { ok: false, reason: 'checkpoint-signer-not-author' };
  const { sig, ...unsigned } = c;
  if (!verifyBytes(c.pub, DOMAIN + 'checkpoint\n' + canon(unsigned), sig)) return { ok: false, reason: 'bad-checkpoint-signature' };
  return { ok: true };
}
// The record to anchor outside the carrier before sleep: small, hashable,
// and enough for a waking agent to hold as its floor.
export function anchorRecord(c) {
  return { spec: SPEC, workspace: c.workspace, count: c.count, head: c.head,
    prevCheckpointHash: c.prevCheckpointHash, checkpointHash: checkpointHash(c) };
}
const nonceKey = (e) => `${e.workspace}:${e.author}:${e.nonce}`;
function checkEntry(e, i, prev, seen, workspace) {
  if (e.spec !== SPEC) return { ok: false, reason: 'unknown-entry-spec', at: i };
  if (workspace !== null && e.workspace !== workspace) return { ok: false, reason: 'wrong-workspace', at: i };
  if (e.prev !== prev) return { ok: false, reason: 'broken-prev', at: i };
  if (seen.has(nonceKey(e))) return { ok: false, reason: 'nonce-reuse', at: i };
  seen.add(nonceKey(e));
  const { sig, hash, ...unsigned } = e;
  if (!verifyBytes(e.pub, DOMAIN + canon(unsigned), sig)) return { ok: false, reason: 'bad-signature', at: i };
  if (sha256(DOMAIN + canon({ ...unsigned, sig })) !== hash) return { ok: false, reason: 'bad-hash', at: i };
  return null;
}
export function verifyChain(chain, cp = null) {
  const seen = new Set(); let prev = null;
  const workspace = chain[0]?.workspace ?? null;
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    if (e.seq !== i) return { ok: false, reason: 'gap-or-reorder', at: i };
    const bad = checkEntry(e, i, prev, seen, workspace);
    if (bad) return bad;
    prev = e.hash;
  }
  if (cp && (cp.count !== chain.length || cp.head !== prev)) return { ok: false, reason: 'checkpoint-mismatch' };
  return { ok: true, count: chain.length, head: prev };
}
// Resume: a waking agent holds a checkpoint and, in v0.2, a floor — the
// highest {count, head} it saw anchored on a channel the carrier does not
// control. The tail must extend the checkpoint head exactly, the checkpoint
// must not sit below the floor (rollback) or beside it (equal-count fork),
// and the result names the next checkpoint to sign and publish.
export function resume(cp, tail, authors = null, floor = null) {
  const vc = verifyCheckpoint(cp, authors);
  if (!vc.ok) return vc;
  if (floor) {
    if (cp.workspace !== floor.workspace) return { ok: false, reason: 'floor-wrong-workspace' };
    if (cp.count < floor.count) return { ok: false, reason: 'checkpoint-below-high-water' };
    if (cp.count === floor.count && cp.head !== floor.head) return { ok: false, reason: 'equal-count-fork' };
  }
  if (!tail.length) return cp.count === 0 ? { ok: true, head: null } : { ok: false, reason: 'empty-tail' };
  if (tail[0].prev !== cp.entryHashAtCount || tail[0].seq !== cp.count)
    return { ok: false, reason: 'tail-does-not-extend-checkpoint' };
  let prev = cp.head; const seen = new Set();
  for (let i = 0; i < tail.length; i++) {
    const e = tail[i];
    if (e.seq !== cp.count + i) return { ok: false, reason: 'broken-tail', at: i };
    const bad = checkEntry(e, i, prev, seen, cp.workspace);
    if (bad) return bad;
    prev = e.hash;
  }
  const count = cp.count + tail.length;
  return { ok: true, count, head: prev,
    publishNext: { spec: SPEC, workspace: cp.workspace, count, head: prev,
      prevCheckpointHash: checkpointHash(cp) } };
}
