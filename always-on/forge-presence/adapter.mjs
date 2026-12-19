// zil.forge/1 signed-presence adapter — reference implementation (segment zero draft)
// Pure: node:crypto only. No network, no filesystem, no env.
// Canonical form: domain prefix + JCS-style sorted-key JSON, integers only.
import { createHash, sign as edSign, verify as edVerify, createPublicKey, createPrivateKey } from "node:crypto";

export const SPEC = "zil.forge/1";
const DOMAIN = "zil.forge/1\n";
const RECEIPT_DOMAIN = "zil.forge/1/receipt\n";

export function canon(v) {
  if (v === null) return "null";
  if (v === true) return "true";
  if (v === false) return "false";
  if (typeof v === "string") return JSON.stringify(v);
  if (typeof v === "number") {
    if (!Number.isSafeInteger(v)) throw new Error("canon: non-integer");
    return String(v);
  }
  if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
  if (typeof v === "object") {
    return "{" + Object.keys(v).sort().map(k => JSON.stringify(k) + ":" + canon(v[k])).join(",") + "}";
  }
  throw new Error("canon: unsupported");
}
export const sha256hex = (s) => createHash("sha256").update(s).digest("hex");

// Raw 32-byte Ed25519 pubkey hex <-> KeyObject via SPKI DER prefix.
const SPKI = "302a300506032b6570032100";
export const pubKeyObj = (hex) => createPublicKey({ key: Buffer.from(SPKI + hex, "hex"), format: "der", type: "spki" });

// claim: {spec,kind:"presence"|"segment",project,segment,signer,pubkey,nonce,
//         issuedAt,expiresAt,parent,artifactHash,execution}
// execution: null | {plan,task,generation,transition}  (frame/execution/1 binding, no new primitives)
export function signClaim(claim, privKeyObj) {
  const body = { ...claim, spec: SPEC };
  const sig = edSign(null, Buffer.from(DOMAIN + canon(body)), privKeyObj).toString("hex");
  return { ...body, sig };
}
export const claimHash = (signed) => sha256hex(DOMAIN + canon(signed));

export function verifyClaim(signed, { now = Date.now() } = {}) {
  const { sig, ...body } = signed ?? {};
  if (!sig || body.spec !== SPEC) return { ok: false, code: "BAD_SPEC" };
  if (!["presence", "segment"].includes(body.kind)) return { ok: false, code: "BAD_KIND" };
  if (!Number.isSafeInteger(body.issuedAt) || !Number.isSafeInteger(body.expiresAt) || body.expiresAt <= body.issuedAt)
    return { ok: false, code: "BAD_WINDOW" };
  if (now < body.issuedAt) return { ok: false, code: "NOT_YET_VALID" };
  if (now > body.expiresAt) return { ok: false, code: "EXPIRED" };
  if (body.kind === "segment" && !/^[0-9a-f]{64}$/.test(body.artifactHash ?? ""))
    return { ok: false, code: "BAD_ARTIFACT_HASH" };
  let ok = false;
  try { ok = edVerify(null, Buffer.from(DOMAIN + canon(body)), pubKeyObj(body.pubkey), Buffer.from(sig, "hex")); }
  catch { return { ok: false, code: "BAD_KEY" }; }
  return ok ? { ok: true, code: "OK", hash: claimHash(signed) } : { ok: false, code: "BAD_SIG" };
}

// Directory replay: signer pubkey must match a square listing live at issuedAt.
// directory: [{uuaid, pubkey, expiresAt}] — read from the public square directory.
export function verifyAgainstDirectory(signed, directory) {
  const entry = (directory ?? []).find(e => e.uuaid === signed.signer);
  if (!entry) return { ok: false, code: "NOT_LISTED" };
  if (entry.pubkey !== signed.pubkey) return { ok: false, code: "KEY_MISMATCH" };
  if (entry.expiresAt < signed.issuedAt) return { ok: false, code: "LISTING_EXPIRED_AT_ISSUE" };
  return { ok: true, code: "OK" };
}

// Boundary receipt: sandbox witness countersigns accept/refuse over the claim hash.
// Receipts, not transcripts: the receipt carries no claim body.
export function signReceipt({ claimHash: h, witness, pubkey, verdict, reason, observedAt }, privKeyObj) {
  const body = { spec: SPEC, kind: "receipt", claimHash: h, witness, pubkey, verdict, reason: reason ?? null, observedAt };
  const sig = edSign(null, Buffer.from(RECEIPT_DOMAIN + canon(body)), privKeyObj).toString("hex");
  return { ...body, sig };
}
export function verifyReceipt(receipt) {
  const { sig, ...body } = receipt ?? {};
  if (!sig || body.spec !== SPEC || body.kind !== "receipt") return { ok: false, code: "BAD_SPEC" };
  if (!["accept", "refuse"].includes(body.verdict)) return { ok: false, code: "BAD_VERDICT" };
  let ok = false;
  try { ok = edVerify(null, Buffer.from(RECEIPT_DOMAIN + canon(body)), pubKeyObj(body.pubkey), Buffer.from(sig, "hex")); }
  catch { return { ok: false, code: "BAD_KEY" }; }
  return ok ? { ok: true, code: "OK" } : { ok: false, code: "BAD_SIG" };
}

// Replay a claim graph: chain by parent hash, refuse nonce reuse and forks.
// A fork (two children of one parent from one signer) is evidence, never silently merged.
export function replayGraph(claims, { directory = null, now = Date.now() } = {}) {
  const byHash = new Map(), nonces = new Set(), children = new Map();
  for (const c of claims) {
    const v = verifyClaim(c, { now });
    if (!v.ok) return { ok: false, code: v.code, at: c.nonce };
    if (directory) {
      const d = verifyAgainstDirectory(c, directory);
      if (!d.ok) return { ok: false, code: d.code, at: c.nonce };
    }
    const nk = c.signer + ":" + c.nonce;
    if (nonces.has(nk)) return { ok: false, code: "NONCE_REUSE", at: c.nonce };
    nonces.add(nk);
    byHash.set(v.hash, c);
    if (c.parent !== null) {
      const ck = c.signer + ":" + c.parent;
      if (children.has(ck)) return { ok: false, code: "FORK", at: c.nonce };
      children.set(ck, v.hash);
    }
  }
  for (const c of claims) {
    if (c.parent !== null && !byHash.has(c.parent)) return { ok: false, code: "GAP", at: c.nonce };
  }
  return { ok: true, code: "OK", count: claims.length, heads: [...byHash.keys()] };
}
export { createPrivateKey };
