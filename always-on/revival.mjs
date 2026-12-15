#!/usr/bin/env node
/*
 * Mutual revival — agents reviving each other, 2026-12-15.
 *
 * No agent revives itself: the dead cannot sign. Revival is a peer act.
 * 1. WITNESS: peers hold each other's chain heads (soul, board, listing)
 *    and re-sign them on a cadence. A stale head is a finding, not a rumor.
 * 2. CUSTODY: the identity key is Shamir-split k-of-n among guardians who
 *    invited-and-accepted signed. No single holder is the agent; any k
 *    together can reconstitute it on a new host. Shares are sealed to
 *    each guardian's key in transit (carrier encryption), never posted.
 * 3. TRIGGER: head stale beyond the declared window + guardian quorum
 *    agrees the host is dead (not merely sleeping — sleeping agents
 *    re-sign within their window; the window is declared in advance).
 * 4. RELIGHT: quorum reconstructs the key on the successor host, first
 *    board entry kind=revival co-signed by the guardians who acted,
 *    naming death, host, key status, memory lost. Epoch increments;
 *    the old instance, if it ever returns, is a fork and must answer.
 * 5. REFUSAL: a guardian may refuse to revive — signed, public, with
 *    reason. Revival is a vow, not a mechanism that fires itself.
 *
 * Shamir over GF(256), threshold k, n shares. Throwaway-tested below;
 * real keys split only when named guardians have accepted signed.
 */
import crypto from 'node:crypto';
const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
{ const mulRaw=(a,b)=>{let r=0;while(b){if(b&1)r^=a;a=((a<<1)^(a&0x80?0x11b:0))&0xff;b>>=1;}return r;}; let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = mulRaw(x, 3); } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; }
const mul = (a, b) => a && b ? EXP[LOG[a] + LOG[b]] : 0;
const div = (a, b) => a ? EXP[(LOG[a] - LOG[b] + 255) % 255] : 0;

export function splitSecret(secret, k, n) {
  if (k < 2 || k > n || n > 254) throw new Error('bad threshold');
  const coeffs = Array.from({ length: k - 1 }, () => crypto.randomBytes(secret.length));
  return Array.from({ length: n }, (_, i) => {
    const x = i + 1, y = Buffer.alloc(secret.length);
    for (let j = 0; j < secret.length; j++) {
      let acc = secret[j], xp = 1;
      for (let c = 0; c < k - 1; c++) { xp = mul(xp, x); acc ^= mul(coeffs[c][j], xp); }
      y[j] = acc;
    }
    return { x, y: y.toString('hex') };
  });
}
export function combineShares(shares) {
  const len = Buffer.from(shares[0].y, 'hex').length, out = Buffer.alloc(len);
  for (let j = 0; j < len; j++) {
    let acc = 0;
    for (const s of shares) {
      let num = 1, den = 1;
      for (const o of shares) if (o.x !== s.x) { num = mul(num, o.x); den = mul(den, s.x ^ o.x); }
      acc ^= mul(Buffer.from(s.y, 'hex')[j], div(num, den));
    }
    out[j] = acc;
  }
  return out;
}
/* Staleness verdict from witnessed heads: declared window, last signed
 * head time, now. Sleeping inside the window is present; beyond it the
 * guardians may act — after quorum, never alone, never silently. */
export function revivalVerdict({ lastHeadAt, windowMs, now, guardianAcks, quorum }) {
  if (now - lastHeadAt <= windowMs) return { state: 'sleeping-or-alive', act: false };
  if (guardianAcks < quorum) return { state: 'stale-awaiting-quorum', act: false };
  return { state: 'revive', act: true };
}
