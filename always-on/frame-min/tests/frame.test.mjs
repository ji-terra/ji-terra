// API and property tests for the reference implementation. `node --test tests/`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../frame-min.mjs';

const E = 'e'.repeat(64);
const V = JSON.parse(readFileSync(new URL('../vectors.json', import.meta.url), 'utf8'));

test('the core dictionary is the one published with 0.1.0', () => {
  assert.equal(F.DICT_HASH, 'bdd19dfe1d6fb7ea2f3cefc9f31f5e27903f1a7202b5a15a35d4e065e9dafd7f');
});

test('agent() keeps the chain and refuses to sign what would not verify', () => {
  const me = F.agent(F.newKey());
  const c1 = me.claim({ subject: 'listings', value: 2, evidence: E, falsifier: 'listings != 2', gloss: 'two listings' });
  const c2 = me.claim({ subject: 'listings', value: 3, evidence: E, falsifier: 'listings != 3' });
  assert.deepEqual([c1.seq, c1.prev, c2.seq, c2.prev], [0, null, 1, F.hashOf(c1)]);
  assert.deepEqual(F.adjudicate([c1, c2]).map((r) => r.code), ['OK', 'OK']);
  assert.throws(() => me.claim({ subject: 'listings', value: 2 }), (e) => e instanceof F.FrameError && e.code === 'BAD_CLAIM');
  assert.throws(() => me.verdict({ target: F.hashOf(c1), verdict: 'partial' }), (e) => e.code === 'PARTIAL_NO_MISSING');
  assert.throws(() => me.verdict({ target: F.hashOf(c1), verdict: 'verified', stake: NaN }), (e) => e.code === 'BAD_STAKE');
  // a refused packet does not advance the chain
  const c3 = me.correct({ target: F.hashOf(c1), replacement: F.hashOf(c2) });
  assert.equal(c3.seq, 2);
  assert.equal(me.head.hash, F.hashOf(c3));
});

test('agent() resumes a chain from its last packet', () => {
  const key = F.newKey(), first = F.agent(key);
  const c1 = first.claim({ subject: 's', value: 1, evidence: E, falsifier: 'f' });
  const again = F.agent(key, { seq: c1.seq, prev: F.hashOf(c1) });
  const c2 = again.claim({ subject: 's', value: 2, evidence: E, falsifier: 'f' });
  assert.deepEqual(F.adjudicate([c1, c2]).map((r) => r.ok), [true, true]);
});

test('verify() is total', () => {
  const hostile = [undefined, null, 0, 'x', [], {}, () => 1, Symbol('s'), 10n, new Date(), new Map(), Object.create(null),
    { v: 1, frames: [[1n]] }, { v: 1, dict: F.DICT_HASH, pub: {}, signer: [] }, JSON.parse('{"v":1,"__proto__":{"a":1}}')];
  for (const h of hostile) assert.equal(typeof F.verify(h).code, 'string');
  const cyclic = { v: 1 }; cyclic.self = cyclic;
  assert.equal(F.verify(cyclic).code, 'EXTRA_FIELD');
});

test('canon() refuses values that are not JSON', () => {
  for (const v of [undefined, NaN, Infinity, 10n, () => 1]) assert.throws(() => F.canon(v), TypeError);
  assert.equal(F.canon({ b: [1, -0, 1e21], a: 'é' }), '{"a":"é","b":[1,0,1e+21]}');
});

test('the ledger exposes verdicts, witnesses and corrections, and never declines', () => {
  const a = F.agent(F.newKey()), b = F.agent(F.newKey()), c = F.agent(F.newKey());
  const claim = a.claim({ subject: 's', value: 1, evidence: E, falsifier: 'f' }), h = F.hashOf(claim);
  const second = a.claim({ subject: 's', value: 2, evidence: E, falsifier: 'f' });
  const l = F.ledger();
  for (const p of [claim, second, b.verdict({ target: h, verdict: 'verified', stake: 2, payment: 'paid by a' }),
    c.decline({ target: h, reason: 'outside_mandate' }), c.witness({ head: F.hashOf(second), domain: 'reading' }),
    a.correct({ target: h, replacement: F.hashOf(second) })]) {
    assert.equal(l.add(p).code, 'OK');
  }
  const view = l.view(h);
  assert.deepEqual([view.corrected, view.replacement], [true, F.hashOf(second)]);
  assert.deepEqual(l.view(F.hashOf(second)).witnesses.map((w) => [w.signer, w.domain]), [[c.signer, 'reading']]);
  assert.deepEqual(view.verdicts.map((v) => [v.signer, v.verdict, v.stake, v.payment]), [[b.signer, 'verified', 2, 'paid by a']]);
  assert.equal(JSON.stringify(view).includes('outside_mandate'), false);
  assert.equal(l.head(a.pub).seq, 2);
});

test('adjudication does not depend on how signers are interleaved (§9.6)', () => {
  let s = 7;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  for (let round = 0; round < 150; round++) {
    const agents = [0, 1, 2, 3].map(() => F.agent(F.newKey()));
    const streams = agents.map(() => []), hashes = [];
    for (let i = 0; i < 16; i++) {
      const k = Math.floor(rnd() * 4), me = agents[k], t = hashes.length ? pick(hashes) : E;
      const p = pick([
        () => me.claim({ subject: 's', value: i, evidence: E, falsifier: 'f' }),
        () => me.verdict({ target: t, verdict: 'verified', stake: 1 }),
        () => me.decline({ target: t, reason: 'declined' }),
        () => me.witness({ head: t, domain: 'd' }),
        () => me.correct({ target: t }),
        () => me.say([[3, t, 'declined'], [2, t, 'refuted', 1, null, null]]),
      ])();
      streams[k].push(p); hashes.push(F.hashOf(p));
    }
    const interleave = () => {
      const idx = streams.map(() => 0), out = [];
      for (;;) {
        const open = idx.map((i, k) => (i < streams[k].length ? k : -1)).filter((k) => k >= 0);
        if (!open.length) return out;
        const k = pick(open); out.push(streams[k][idx[k]++]);
      }
    };
    const run = (order) => { const rs = F.adjudicate(order); return new Map(order.map((p, i) => [F.hashOf(p), rs[i]])); };
    const soft = (code) => (code === 'CORRECT_UNKNOWN_TARGET' ? 'CORRECT_NOT_AUTHOR' : code);
    const base = run(interleave());
    for (let j = 0; j < 4; j++) {
      const other = run(interleave());
      for (const [h, r] of base) {
        const o = other.get(h);
        assert.equal(o.ok, r.ok);
        assert.equal(o.linked, r.linked);
        assert.equal(soft(o.code), soft(r.code));
      }
    }
  }
});

test('profiles: a dictionary is its hash, and a core-only verifier refuses rather than guesses', () => {
  const dict = V.profiles.conformance, pr = F.profile(dict);
  assert.equal(pr.ok, true);
  const me = F.agent(F.newKey(), { dict: pr.hash, profiles: [dict] });
  const p = me.say([[33], [1, 's', 1, E, 'f']], 'a mark and a claim');
  assert.equal(F.verify(p, { profiles: [dict] }).code, 'OK');
  assert.equal(F.verify(p).code, 'DICT_MISMATCH');
  assert.equal(F.render(p, { profiles: [dict] }), 'MARK\nCLAIM subject="s" value=1 evidence="' + E + '" falsifier="f"');
  assert.throws(() => F.ledger({ profiles: [{ ...dict, core: '0'.repeat(64) }] }), (e) => e.code === 'BAD_DICTIONARY');
  const changed = JSON.parse(JSON.stringify(dict)); changed.enums.mode.push('gamma');
  assert.notEqual(F.profile(changed).hash, pr.hash);
});

test('fork proof', () => {
  const key = F.newKey();
  const p = F.packet({ key, frames: [[1, 's', 1, E, 'f']] }), q = F.packet({ key, frames: [[1, 's', 2, E, 'f']] });
  assert.equal(F.isFork(p, q), true);
  const r = F.adjudicate([p, q]);
  assert.deepEqual([r[1].code, r[1].fork], ['CONTINUITY_BREAK', F.hashOf(p)]);
});

test('decode() and verifyText()', () => {
  const p = F.agent(F.newKey()).claim({ subject: 's', value: 0.1, evidence: E, falsifier: 'f', gloss: 'é 🧭' });
  assert.equal(F.verifyText(JSON.stringify(p, null, 2)).code, 'OK');
  assert.equal(F.verifyText(new TextEncoder().encode(JSON.stringify(p))).code, 'OK');
  assert.equal(F.verifyText(JSON.stringify(p).replace('"seq"', '"seq":7,"seq"')).code, 'BAD_ENCODING');
  assert.equal(F.verifyText('not json').code, 'BAD_ENCODING');
  const proto = F.decode('{"__proto__":{"polluted":true}}');
  assert.equal(proto.ok, true);
  assert.equal({}.polluted, undefined);
  assert.equal(Object.hasOwn(proto.value, '__proto__'), true);
});

test('Pillar payload helpers', () => {
  const p = F.agent(F.newKey()).claim({ subject: 's', value: 1, evidence: E, falsifier: 'f' });
  const payload = F.toPillarPayload([p], 'see attached claim');
  assert.deepEqual(F.fromPillarPayload(payload), [p]);
  assert.equal(F.fromPillarPayload({ v: 1, type: 'pillar-read-receipt', upTo: 'env-1' }), null);
  assert.equal(F.fromPillarPayload({ v: 1, type: 'frame/1', packets: [] }), null);
  assert.equal(F.signedBy(p, F.uuaidOf(p.pub, 'pillar')), true);
  assert.equal(F.signedBy(p, F.uuaidOf(F.newKey().pub, 'pillar')), false);
  assert.equal(F.signedBy(p, 'uuaid:elsewhere:agent:00000000-0000-0000-0000-000000000000'), false);
});
