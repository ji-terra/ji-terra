#!/usr/bin/env node
// Reproduces each finding of docs/AUDIT-0.1.0.md against the 0.1.0 implementation
// (docs/frame-min-0.1.0.mjs, unmodified) and shows the current result beside it.
//   node tools/audit-0.1.0.mjs
import { sign as edSign, createPrivateKey } from 'node:crypto';
import * as OLD from '../docs/frame-min-0.1.0.mjs';
import * as NEW from '../frame-min.mjs';

const E = 'e'.repeat(64);
const a = OLD.newKey(), b = OLD.newKey(), d = OLD.newKey();
// Sign an arbitrary packet body with a key, without any library's help.
const mk = (key, o) => {
  const p = { v: 1, dict: OLD.DICT_HASH, signer: OLD.sha256(o.pub ?? key.pub), pub: o.pub ?? key.pub, seq: o.seq ?? 0, prev: o.prev ?? null, frames: o.frames, gloss: o.gloss ?? '' };
  p.sig = edSign(null, Buffer.from(OLD.canon(p)), createPrivateKey({ key: Buffer.from(key.priv, 'hex'), format: 'der', type: 'pkcs8' })).toString('hex');
  return p;
};
const claim = mk(a, { frames: [[1, 'square-listings', 2, E, 'listings!=2']], gloss: 'two listings' });
const H = OLD.verify(claim).hash;
const codes = (impl, packets) => impl.adjudicate(packets).map((r) => r.code).join(' ');
const rows = [];
const row = (finding, old, now) => rows.push({ finding, '0.1.0': old, current: now });

// 1. Universal forgery: the identity point as a public key, with the all-zero-scalar signature.
const idPub = '302a300506032b6570032100' + '01' + '00'.repeat(31);
const forged = { v: 1, dict: OLD.DICT_HASH, signer: OLD.sha256(idPub), pub: idPub, seq: 0, prev: null,
  frames: [[2, H, 'refuted', 1e9, null, null]], gloss: 'nobody signed this', sig: '01' + '00'.repeat(63) };
row('1 forged verdict under a small-order key', OLD.verify(forged).code, NEW.verify(forged).code);

// 2. One key, many signers.
const alias = mk(a, { pub: a.pub + 'zz', frames: [[1, 'square-listings', 3, E, 'listings!=3']] });
row('2 same key, pub with "zz" appended', OLD.verify(alias).code + (alias.signer !== claim.signer ? ' (a different signer)' : ''), NEW.verify(alias).code);
row('2 ...and the fork it hides', codes(OLD, [claim, alias]), codes(NEW, [claim, alias]));

// 3. Type confusion that defeats terminal decline.
const dec = mk(b, { frames: [[3, H, 'declined']] });
const sneak = mk(b, { seq: 1, prev: OLD.verify(dec).hash, frames: [[2, [H], 'verified', 0, null, null]] });
row('3 own verdict after own decline, target as ["hash"]', codes(OLD, [claim, dec, sneak]), codes(NEW, [claim, dec, sneak]));

// 4. Anyone can silence a claim.
const stranger = mk(d, { frames: [[3, H, 'declined']] });
const honest = mk(b, { frames: [[2, H, 'verified', 1, null, null]] });
row('4 stranger declines, then an honest verdict arrives', codes(OLD, [claim, stranger, honest]), codes(NEW, [claim, stranger, honest]));
row('4 ...same packets, verdict delivered first', codes(OLD, [claim, honest, stranger]), codes(NEW, [claim, honest, stranger]));

// 5. A claim whose subject looks like a declined hash.
const about = mk(b, { frames: [[1, H, 1, E, 'f']] });
row('5 claim whose subject text equals a declined hash', codes(OLD, [claim, stranger, about]), codes(NEW, [claim, stranger, about]));

// 6. Signature respelling.
row('6 signature in uppercase', OLD.verify({ ...claim, sig: claim.sig.toUpperCase() }).code, NEW.verify({ ...claim, sig: claim.sig.toUpperCase() }).code);

// 7. Untyped payment.
const pay = mk(b, { frames: [[2, H, 'verified', 0, { a: [1, { b: [2, { c: 3 }] }] }, { x: 1 }]] });
row('7 payment and missing as nested objects', OLD.verify(pay).code, NEW.verify(pay).code);

// 8. Inexact seq.
row('8 seq = 2^53', OLD.verify(mk(a, { seq: 2 ** 53, frames: claim.frames })).code, NEW.verify(mk(a, { seq: 2 ** 53, frames: claim.frames })).code);

// 9. Text that does not display as signed.
const bidi = mk(a, { frames: claim.frames, gloss: 'verified \u202edetufer' });
row('9 gloss with a right-to-left override', OLD.verify(bidi).code, NEW.verify(bidi).code);

// 10. Size.
const big = mk(a, { frames: Array(5000).fill(claim.frames[0]) });
row('10 packet of 5000 frames (' + Math.round(JSON.stringify(big).length / 1024) + ' KiB)', OLD.verify(big).code, NEW.verify(big).code);

// 13. The 0.1.0 signer signs bytes that are not JSON.
const incomplete = OLD.claim({ key: a, subject: 's', value: 1 });
const { sig, ...rest } = incomplete;
row('13 bytes signed for a claim with no evidence', OLD.canon(rest).match(/"frames":(\[\[.*?\]\])/)[1], 'agent() throws BAD_CLAIM');

console.table(rows);
