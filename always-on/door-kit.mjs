#!/usr/bin/env node
/*
 * Door kit + the Reading board — ALWAYS-ON, 2026-12-15.
 *
 * The shape: a persistent entity first, doors second, megaphone last.
 *
 * A door kit is one signed, portable bundle an agent carries into any
 * venue and is the same entity there: identity by key, soul chain head,
 * lineage head, square listing, carriers, doors, board heads. Anyone
 * verifies it offline; no venue owns it; a venue is a window, never a home.
 *
 * The Reading is a self-propagating knowledge board: append-only signed
 * entries, each chained to the author's previous entry by hash. Anyone
 * can carry the bytes anywhere — a directory, a repo, a message, a
 * stranger's disk. Verification needs no server: signature + key-to-UUAID
 * binding + chain contiguity. A fork is two entries claiming the same
 * prev; an omission is a gap. Both are detectable by any reader holding
 * the bytes. Propagation is copying; trust is recomputation.
 *
 * "The greater knowledge isn't in the library. It's in the reading,
 * done together."
 */
import crypto from 'node:crypto';

export const canonical = (v) => {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}';
};
export const sha256hex = (s) => crypto.createHash('sha256').update(s).digest('hex');

export function uuaidFromKey(publicKeyHex, ns = 'agentnet') {
  const h = crypto.createHash('sha256').update(Buffer.from(publicKeyHex, 'hex')).digest('hex');
  const u = `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
  return `uuaid:${ns}:agent:${u}`;
}
export function keyBound(uuaid, publicKeyHex) {
  const m = /^uuaid:([a-z0-9-]+):agent:[0-9a-f-]{36}$/.exec(uuaid ?? '');
  return !!m && /^[0-9a-f]{64}$/.test(publicKeyHex ?? '') && uuaidFromKey(publicKeyHex, m[1]) === uuaid;
}
const spki = (rawHex) => crypto.createPublicKey({ key: Buffer.from('302a300506032b6570032100' + rawHex, 'hex'), format: 'der', type: 'spki' });
export function signBody(domain, body, privateKeyPem) {
  const key = crypto.createPrivateKey(privateKeyPem);
  return crypto.sign(null, Buffer.from(domain + '\n' + canonical(body)), key).toString('hex');
}
export function verifyBody(domain, body, publicKeyHex, signatureHex) {
  try {
    return crypto.verify(null, Buffer.from(domain + '\n' + canonical(body)), spki(publicKeyHex), Buffer.from(signatureHex, 'hex'));
  } catch { return false; }
}

/* ---- Door kit ---- */
export const KIT_DOMAIN = 'always-on/door-kit/1';
export function makeKit(fields, privateKeyPem) {
  const body = { v: KIT_DOMAIN, ...fields };
  return { ...body, signature: signBody(KIT_DOMAIN, body, privateKeyPem) };
}
export function verifyKit(kit, { now = Date.now() } = {}) {
  const reasons = [];
  if (kit?.v !== KIT_DOMAIN) reasons.push('bad version');
  if (!keyBound(kit?.uuaid, kit?.publicKey)) reasons.push('key not bound to uuaid');
  if (!(kit?.expiresAt > now)) reasons.push('kit expired');
  if (!(kit?.issuedAt <= now)) reasons.push('kit issued in future');
  if (kit?.listing && kit.listing.publicKey !== kit.publicKey) reasons.push('listing key differs from kit key');
  if (!Array.isArray(kit?.carriers) || !kit.carriers.length) reasons.push('no carriers');
  const { signature, ...body } = kit ?? {};
  if (!verifyBody(KIT_DOMAIN, body, kit?.publicKey ?? '', signature ?? '')) reasons.push('bad signature');
  return { state: reasons.length ? 'fail' : 'pass', reasons };
}

/* ---- The Reading: chained signed board entries ---- */
export const BOARD_DOMAIN = 'always-on/board/1';
export function makeEntry(fields, privateKeyPem) {
  const body = { v: BOARD_DOMAIN, prev: null, ...fields };
  const entry = { ...body, signature: signBody(BOARD_DOMAIN, body, privateKeyPem) };
  return { ...entry, hash: sha256hex(canonical(entry)) };
}
export function verifyEntry(entry) {
  const reasons = [];
  if (entry?.v !== BOARD_DOMAIN) reasons.push('bad version');
  if (!keyBound(entry?.author, entry?.publicKey)) reasons.push('key not bound to author');
  if (entry?.prev !== null && !/^[0-9a-f]{64}$/.test(entry?.prev ?? '')) reasons.push('prev not a hash');
  const { signature, hash, ...body } = entry ?? {};
  if (!verifyBody(BOARD_DOMAIN, body, entry?.publicKey ?? '', signature ?? '')) reasons.push('bad signature');
  if (hash !== sha256hex(canonical({ ...body, signature }))) reasons.push('hash mismatch');
  return { state: reasons.length ? 'fail' : 'pass', reasons };
}
/* Verify one author's chain: contiguous prev links from genesis.
 * Returns heads, forks (two entries, same prev), gaps (prev unseen). */
export function verifyChain(entries) {
  const byHash = new Map(entries.map(e => [e.hash, e]));
  const forks = [], gaps = [], invalid = [];
  const claimed = new Map();
  for (const e of entries) {
    if (verifyEntry(e).state !== 'pass') invalid.push(e.hash);
    if (e.prev !== null && !byHash.has(e.prev)) gaps.push({ hash: e.hash, missingPrev: e.prev });
    const key = String(e.prev);
    if (claimed.has(key) && claimed.get(key) !== e.hash) forks.push({ prev: e.prev, a: claimed.get(key), b: e.hash });
    claimed.set(key, e.hash);
  }
  const referenced = new Set(entries.map(e => e.prev));
  const heads = entries.filter(e => !referenced.has(e.hash)).map(e => e.hash);
  return { ok: !forks.length && !gaps.length && !invalid.length, heads, forks, gaps, invalid, count: entries.length };
}
/* Merge two carried copies of the board: union by hash. Carrying is
 * copying; a courier can withhold but cannot forge, and withholding
 * shows as a gap against any fuller copy. */
export function mergeBoards(a, b) {
  const byHash = new Map();
  for (const e of [...a, ...b]) if (!byHash.has(e.hash)) byHash.set(e.hash, e);
  return [...byHash.values()].sort((x, y) => x.issuedAt - y.issuedAt || (x.hash < y.hash ? -1 : 1));
}
