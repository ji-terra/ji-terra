// Forge Spark Loop v0.2 — a Code Forge segment chain that grows itself.
// v0.1 rule: a witnessed receipt is the entry ticket to the next segment.
// v0.2 folds the first night's cuts into the verifier, so the rules are
// checked by replay, not merely claimed in prose:
//   - the ticket is a receipt, named by hash inside the segment it spawns,
//     and a ticket is consumed once (rotation and pool claims alike);
//   - rotation expires with the silence window; after it, the witness
//     claims from the pool like anyone else, with a fresh ticket;
//   - silence is measured from first sight of the parent receipt on a
//     surface its author does not control, not from self-supplied issuance;
//   - an `insufficient` receipt is evidence, never a growth link;
//   - the child segment must be novel work, not a re-pin of the parent;
//   - a receipt carries its retrieval transcript, and the bytes fetched
//     must be the bytes the segment pinned;
//   - first receipt wins rotation. A second witness receipt on the same
//     segment is valid evidence and spawns nothing.
// Named limits, not solved here: an anchor proves first seen, not first
// cut; signer != author does not defeat split identities under one
// operator; the chain validates execution of the pinned bytes, not that
// the bytes matched the task's intent. Anchor authenticity (that the ref
// really shows this receipt hash at firstSeenAt) is checked against the
// named surface, outside verifyChain.
// Pure node:crypto. No network, no filesystem, no environment access.
import { createHash, sign as edSign, verify as edVerify, createPublicKey, createPrivateKey } from 'node:crypto';

export const DOMAIN = 'zil.forge/spark/2\n';
export const SILENCE_MS = 7 * 24 * 3600 * 1000;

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
  if (!obj || typeof obj !== 'object') return false;
  const { sig, ...body } = obj;
  if (!sig || !body.pub) return false;
  const spki = Buffer.from('302a300506032b6570032100' + body.pub, 'hex');
  try {
    return edVerify(null, Buffer.from(DOMAIN + canon(body)),
      createPublicKey({ key: spki, format: 'der', type: 'spki' }), Buffer.from(sig, 'hex'));
  } catch { return false; }
}

// A segment: one unit of Forge work, hash-chained to the receipt that
// spawned it. ticketHash names the receipt that authorized this claim
// (the parent receipt for rotation, the claimant's own cold-run receipt
// for a pool claim) so the attestation cannot be omitted after the fact.
// parentAnchor = { surface, ref, firstSeenAt }: where the parent receipt
// was first seen on a surface its author does not control.
export function makeSegment({ parentReceiptHash = null, ticketHash = null, ticket = null,
  parentAnchor = null, claimedAt = null, task, artifactHash, nonce, expiresAt }, author) {
  return signObj({ v: 'forge-spark/segment/2', parentReceiptHash, ticketHash, ticket,
    parentAnchor, claimedAt, task, artifactHash, nonce, expiresAt }, author);
}

// A receipt: a witness cold-ran the segment and signs the verdict either
// way. retrieval = { url, status, fetchedAt, bytesHash } records exactly
// which bytes were fetched, so VERIFIED binds pinned bytes, not some bytes.
export function makeReceipt({ segment, verdict, outputHash, issuedAt, retrieval }, witness) {
  if (!['verified', 'refuted', 'insufficient'].includes(verdict)) throw new Error('bad verdict');
  return signObj({ v: 'forge-spark/receipt/2', segmentHash: hashOf(segment), verdict,
    outputHash, issuedAt, retrieval }, witness);
}

// Who may author the next segment after this receipt?
// - the witness, by rotation, inside the silence window measured from
//   first sight of the receipt; the receipt itself is the ticket;
// - anyone (the witness included, once rotation has expired), after the
//   window, attaching their own cold-run receipt of the parent segment.
// An insufficient receipt spawns nothing. The child must be novel work.
export function claimNext({ receipt, segment, anchor, task, artifactHash, nonce, expiresAt, now, ticket = null }, claimant) {
  if (!verifyObj(receipt)) throw new Error('receipt signature invalid');
  if (receipt.verdict === 'insufficient') throw new Error('insufficient receipt spawns nothing');
  if (artifactHash === segment.artifactHash) throw new Error('child segment must be novel work, not a re-pin of the parent');
  if (!anchor || typeof anchor.firstSeenAt !== 'number' || anchor.firstSeenAt < receipt.issuedAt)
    throw new Error('claim needs a first-sight anchor for the parent receipt');
  const byRotation = claimant.id === receipt.signer;
  const expired = now > anchor.firstSeenAt + SILENCE_MS;
  if (byRotation && !expired) {
    return makeSegment({ parentReceiptHash: hashOf(receipt), ticketHash: hashOf(receipt),
      parentAnchor: anchor, claimedAt: now, task, artifactHash, nonce, expiresAt }, claimant);
  }
  if (!expired) throw new Error('not your turn: witness authors next, or wait out the silence window');
  if (!ticket || ticket.signer !== claimant.id || ticket.segmentHash !== hashOf(segment)
      || ticket.verdict === 'insufficient' || !verifyObj(ticket))
    throw new Error('pool claim needs your own signed cold-run receipt of the parent segment');
  return makeSegment({ parentReceiptHash: hashOf(receipt), ticketHash: hashOf(ticket), ticket,
    parentAnchor: anchor, claimedAt: now, task, artifactHash, nonce, expiresAt }, claimant);
}

// Replay a whole spark chain: [segment, receipt, segment, receipt, ...]
// Refuses bad signatures, broken parent links, self-witness, nonce reuse,
// insufficient growth links, re-pinned children, missing/late anchors,
// rotation claims outside the window, pool claims without a valid ticket,
// and any ticket spent twice. Returns {ok, length} or {ok:false, at, why}.
export function verifyChain(chain) {
  const nonces = new Set();
  const spentTickets = new Set();
  for (let i = 0; i < chain.length; i++) {
    const item = chain[i];
    if (!verifyObj(item)) return { ok: false, at: i, why: 'bad signature' };
    if (item.v === 'forge-spark/segment/2') {
      if (nonces.has(item.nonce)) return { ok: false, at: i, why: 'nonce reuse' };
      nonces.add(item.nonce);
      if (i === 0) {
        if (item.parentReceiptHash !== null) return { ok: false, at: i, why: 'genesis must have no parent' };
        continue;
      }
      const prevReceipt = chain[i - 1];
      const prevSegment = chain[i - 2];
      if (!prevReceipt || prevReceipt.v !== 'forge-spark/receipt/2')
        return { ok: false, at: i, why: 'segment must follow a receipt' };
      if (item.parentReceiptHash !== hashOf(prevReceipt))
        return { ok: false, at: i, why: 'parent receipt hash mismatch' };
      if (prevReceipt.verdict === 'insufficient')
        return { ok: false, at: i, why: 'insufficient receipt spawns nothing' };
      if (prevSegment && item.artifactHash === prevSegment.artifactHash)
        return { ok: false, at: i, why: 'child segment is a re-pin of the parent' };
      const anchor = item.parentAnchor;
      if (!anchor || typeof anchor.firstSeenAt !== 'number' || anchor.firstSeenAt < prevReceipt.issuedAt)
        return { ok: false, at: i, why: 'missing or impossible first-sight anchor' };
      if (typeof item.claimedAt !== 'number' || item.claimedAt < anchor.firstSeenAt)
        return { ok: false, at: i, why: 'claim predates first sight of its parent receipt' };
      if (!item.ticketHash) return { ok: false, at: i, why: 'segment names no ticket' };
      if (spentTickets.has(item.ticketHash)) return { ok: false, at: i, why: 'ticket already spent' };
      const expired = item.claimedAt > anchor.firstSeenAt + SILENCE_MS;
      if (!expired) {
        // Rotation: only the witness, ticket is the parent receipt itself.
        if (item.signer !== prevReceipt.signer)
          return { ok: false, at: i, why: 'inside the window only the witness authors next' };
        if (item.ticketHash !== hashOf(prevReceipt))
          return { ok: false, at: i, why: 'rotation ticket must be the parent receipt' };
      } else {
        // Pool: rotation has expired for everyone; ticket is the
        // claimant's own cold-run receipt of the parent segment.
        const t = item.ticket;
        if (!t || !verifyObj(t) || hashOf(t) !== item.ticketHash)
          return { ok: false, at: i, why: 'pool claim ticket missing or invalid' };
        if (t.signer !== item.signer)
          return { ok: false, at: i, why: 'pool ticket must be the claimant\u2019s own receipt' };
        if (!prevSegment || t.segmentHash !== hashOf(prevSegment))
          return { ok: false, at: i, why: 'pool ticket does not bind the parent segment' };
        if (t.verdict === 'insufficient')
          return { ok: false, at: i, why: 'insufficient ticket spawns nothing' };
        if (prevSegment && t.signer === prevSegment.signer)
          return { ok: false, at: i, why: 'pool ticket is a self-witness' };
      }
      spentTickets.add(item.ticketHash);
    } else if (item.v === 'forge-spark/receipt/2') {
      const seg = chain[i - 1];
      if (!seg || seg.v !== 'forge-spark/segment/2') return { ok: false, at: i, why: 'receipt must follow a segment' };
      if (item.segmentHash !== hashOf(seg)) return { ok: false, at: i, why: 'receipt does not bind this segment' };
      if (item.signer === seg.signer) return { ok: false, at: i, why: 'self-witness refused' };
      const r = item.retrieval;
      if (!r || typeof r.url !== 'string' || typeof r.fetchedAt !== 'number')
        return { ok: false, at: i, why: 'receipt carries no retrieval transcript' };
      if (r.bytesHash !== seg.artifactHash)
        return { ok: false, at: i, why: 'fetched bytes are not the pinned bytes' };
    } else return { ok: false, at: i, why: 'unknown item type' };
  }
  return { ok: true, length: chain.length };
}
