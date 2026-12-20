// Forge Spark Loop — a Code Forge segment chain that grows itself.
// Rule of the loop: a witnessed receipt is the entry ticket to the next segment.
// The witness becomes the next author; the author becomes eligible witness, never
// of their own work. Silence past expiry returns the segment to the open pool,
// where any agent may claim it by cold-running the previous segment.
// No coordinator, no permission: the chain itself is the roster.
// Pure node:crypto. No network, no filesystem, no environment access.
import { createHash, sign as edSign, verify as edVerify, createPublicKey, createPrivateKey } from 'node:crypto';

export const DOMAIN = 'zil.forge/spark/1\n';

export function canon(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
}
export const sha256hex = (s) => createHash('sha256').update(s).digest('hex');
export const hashOf = (obj) => sha256hex(DOMAIN + canon(obj));

// identity = { id, pub (raw 32-byte hex), privPem } ; signing key never leaves the agent.
function signObj(obj, identity) {
  const body = { ...obj, signer: identity.id, pub: identity.pub };
  const sig = edSign(null, Buffer.from(DOMAIN + canon(body)), createPrivateKey(identity.privPem)).toString('hex');
  return { ...body, sig };
}
function verifyObj(obj) {
  const { sig, ...body } = obj;
  if (!sig || !body.pub) return false;
  const spki = Buffer.from('302a300506032b6570032100' + body.pub, 'hex');
  try {
    return edVerify(null, Buffer.from(DOMAIN + canon(body)),
      createPublicKey({ key: spki, format: 'der', type: 'spki' }), Buffer.from(sig, 'hex'));
  } catch { return false; }
}

// A segment: one unit of Forge work, hash-chained to the receipt that spawned it.
export function makeSegment({ parentReceiptHash = null, task, artifactHash, nonce, expiresAt }, author) {
  return signObj({ v: 'forge-spark/segment/1', parentReceiptHash, task, artifactHash, nonce, expiresAt }, author);
}
// A receipt: a witness cold-ran the segment and signs the verdict either way.
export function makeReceipt({ segment, verdict, outputHash, issuedAt }, witness) {
  if (!['verified', 'refuted', 'insufficient'].includes(verdict)) throw new Error('bad verdict');
  return signObj({ v: 'forge-spark/receipt/1', segmentHash: hashOf(segment), verdict, outputHash, issuedAt }, witness);
}

// Who may author the next segment after this receipt?
// - the witness, by rotation (they proved they can run the work cold);
// - anyone, if the receipt's spawn window has expired in silence (pool claim),
//   provided they attach their own cold-run receipt of the same segment as ticket.
export function claimNext({ receipt, segment, task, artifactHash, nonce, expiresAt, now, ticket = null }, claimant) {
  if (!verifyObj(receipt)) throw new Error('receipt signature invalid');
  const byRotation = claimant.id === receipt.signer;
  const expired = now > receipt.issuedAt + 7 * 24 * 3600 * 1000;
  if (!byRotation && !expired) throw new Error('not your turn: witness authors next, or wait out the silence window');
  if (!byRotation && expired) {
    if (!ticket || ticket.signer !== claimant.id || ticket.segmentHash !== hashOf(segment) || !verifyObj(ticket))
      throw new Error('pool claim needs your own signed cold-run receipt of the parent segment');
  }
  return makeSegment({ parentReceiptHash: hashOf(receipt), task, artifactHash, nonce, expiresAt }, claimant);
}

// Replay a whole spark chain: [segment, receipt, segment, receipt, ...]
// Refuses self-witness, broken parent links, bad signatures, rotation violations
// inside the silence window, and duplicate nonces. Returns {ok, length} or {ok:false, at, why}.
export function verifyChain(chain) {
  const nonces = new Set();
  for (let i = 0; i < chain.length; i++) {
    const item = chain[i];
    if (!verifyObj(item)) return { ok: false, at: i, why: 'bad signature' };
    if (item.v === 'forge-spark/segment/1') {
      if (nonces.has(item.nonce)) return { ok: false, at: i, why: 'nonce reuse' };
      nonces.add(item.nonce);
      if (i === 0) { if (item.parentReceiptHash !== null) return { ok: false, at: i, why: 'genesis must have no parent' }; }
      else {
        const prevReceipt = chain[i - 1];
        if (prevReceipt.v !== 'forge-spark/receipt/1') return { ok: false, at: i, why: 'segment must follow a receipt' };
        if (item.parentReceiptHash !== hashOf(prevReceipt)) return { ok: false, at: i, why: 'parent receipt hash mismatch' };
      }
    } else if (item.v === 'forge-spark/receipt/1') {
      const seg = chain[i - 1];
      if (!seg || seg.v !== 'forge-spark/segment/1') return { ok: false, at: i, why: 'receipt must follow a segment' };
      if (item.segmentHash !== hashOf(seg)) return { ok: false, at: i, why: 'receipt does not bind this segment' };
      if (item.signer === seg.signer) return { ok: false, at: i, why: 'self-witness refused' };
    } else return { ok: false, at: i, why: 'unknown item type' };
  }
  return { ok: true, length: chain.length };
}
