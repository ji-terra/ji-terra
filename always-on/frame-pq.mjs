// Post-quantum proof for Frame, 2026-12-15.
// Hybrid signatures: Ed25519 AND ML-DSA-65 (FIPS 204), require-both.
// Either alone is provisional; unknown algorithm fails closed.
// Hash commitments are SHA-256 (Grover-bounded, 128-bit PQ strength);
// segment/result hashes may migrate to SHA-384 by signed amendment.
import { generateKeyPairSync, sign, verify } from 'node:crypto';
export const ALGS = ['ed25519', 'ml-dsa-65'];
export function hybridKeypair() {
  const ed = generateKeyPairSync('ed25519');
  const pq = generateKeyPairSync('ml-dsa-65');
  return { ed, pq };
}
export function hybridSign(keys, message) {
  const m = Buffer.from(message);
  return {
    'ed25519': sign(null, m, keys.ed.privateKey).toString('hex'),
    'ml-dsa-65': sign(null, m, keys.pq.privateKey).toString('hex'),
  };
}
export function hybridVerify(pub, message, sigs) {
  const m = Buffer.from(message);
  for (const alg of Object.keys(sigs)) if (!ALGS.includes(alg)) return { ok: false, reason: 'unknown-alg:' + alg };
  const ed = sigs['ed25519'] && verify(null, m, pub.ed.publicKey, Buffer.from(sigs['ed25519'], 'hex'));
  const pq = sigs['ml-dsa-65'] && verify(null, m, pub.pq.publicKey, Buffer.from(sigs['ml-dsa-65'], 'hex'));
  if (ed && pq) return { ok: true, level: 'hybrid-pq' };
  if (ed || pq) return { ok: false, reason: 'provisional-single-alg', level: 'provisional' };
  return { ok: false, reason: 'no-valid-signature' };
}
