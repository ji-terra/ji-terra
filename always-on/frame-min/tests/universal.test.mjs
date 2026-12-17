// Frame Universal/1: the speaker API, the view, and the properties UNIVERSAL.md promises. `node --test tests/`
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../frame-min.mjs';
import * as U from '../frame-universal.mjs';

const E = 'e'.repeat(64);
const V = JSON.parse(readFileSync(new URL('../vectors.json', import.meta.url), 'utf8'));
const three = () => [0, 1, 2].map(() => U.speaker(F.newKey()));
const book = (...packets) => { const l = U.universe(); for (const p of packets) assert.equal(l.add(p).code, 'OK'); return l; };

test('the universal dictionary is a valid profile of the frozen core, and is the published file', () => {
  const pr = F.profile(U.UNIVERSAL);
  assert.equal(pr.ok, true);
  assert.equal(pr.hash, U.UNIVERSAL_HASH);
  assert.equal(U.UNIVERSAL_HASH, '3b887bdd215338d976f62231f1e3eb2c57942f0bd74946fcce09d7a11d8fa20b');
  assert.equal(U.UNIVERSAL.core, 'bdd19dfe1d6fb7ea2f3cefc9f31f5e27903f1a7202b5a15a35d4e065e9dafd7f');
  assert.deepEqual(JSON.parse(readFileSync(new URL('../profiles/universal-1.json', import.meta.url), 'utf8')), U.UNIVERSAL);
  for (const code of Object.keys(U.UNIVERSAL.verbs)) assert.ok(Number(code) >= 32 && Number(code) <= 255);
});

test('speaker() covers every verb, keeps one chain, and refuses to sign what would not verify', () => {
  const [a, b] = three();
  const r = a.request({ to: b.signer, action: 'translate', input: { text: 'hello' }, by: 1800000000000, price: { amount: 250, unit: 'USD-cents' }, gloss: 'please' });
  const h = F.hashOf(r);
  const g = a.grant({ to: b.signer, scope: 'everything' });
  const packets = [r, g,
    a.ask({ question: 'who is there?' }), a.offer({ terms: 'one review', until: 1800000000000 }),
    a.accept({ target: h }), a.progress({ target: h, state: 'working' }), a.deliver({ target: h, result: [1, 2] }),
    a.link({ target: h, relation: 'extends' }), a.vote({ target: h, choice: 'yes' }),
    a.speaks({ dicts: [{ dict: U.UNIVERSAL_HASH, label: 'universal' }, { dict: F.DICT_HASH }] }), a.can({ skill: 'translate' }),
    a.pay({ to: b.signer, amount: 250, unit: 'USD-cents', for: h }), a.bond({ for: h, amount: 1, unit: 'USD', proof: 'escrow:1' }),
    a.claim({ subject: 's', value: 1, evidence: E, falsifier: 'f' }), a.verdict({ target: h, verdict: 'verified' }),
    a.witness({ head: h, domain: 'square' }), a.correct({ target: h }), a.decline({ target: E, reason: 'declined' })];
  assert.deepEqual(packets.map((p) => p.seq), packets.map((_, i) => i));
  const l = U.universe();
  assert.deepEqual(packets.map((p) => l.add(p).code), packets.map(() => 'OK'));
  const used = new Set(packets.flatMap((p) => p.frames.map((f) => f[0])));
  for (const code of [1, 2, 3, 4, 5, ...Object.keys(U.UNIVERSAL.verbs).map(Number)]) assert.ok(used.has(code) || code === 45, 'verb ' + code);
  assert.deepEqual(b.accept({ target: h, under: F.hashOf(g) }).frames[0], [45, F.hashOf(g)]);
  for (const bad of [() => a.ask({}), () => a.vote({ target: h, choice: 'maybe' }), () => a.pay({ to: 'bob', amount: 1, unit: 'USD' }),
    () => a.request({ action: 'x', input: { a: '\u0000' } }), () => a.grant({ scope: 'x' })]) {
    assert.throws(bad, (e) => e instanceof F.FrameError && e.code === 'BAD_ARGS');
  }
  assert.equal(a.head.seq, packets.length - 1);              // refused packets did not advance the chain
  assert.equal(U.verbName(33), 'REQUEST'); assert.equal(U.verbName(2), 'VERDICT'); assert.equal(U.verbName(38), null);
});

test('a verifier without the dictionary refuses; one with it needs nothing else', () => {
  const [a] = three();
  const p = a.ask({ question: 'anyone?' });
  assert.equal(F.verify(p).code, 'DICT_MISMATCH');
  assert.equal(F.verify(p, { profiles: [U.UNIVERSAL] }).code, 'OK');
  assert.equal(F.render(p, { profiles: [U.UNIVERSAL] }), 'ASK to=null question="anyone?" context=null about=null');
});

test('the view never refuses and never invents: nonsense packets are accepted and change nothing', () => {
  const [a, b, c] = three();
  const l = book(b.accept({ target: E }), b.deliver({ target: E, result: 1 }), c.progress({ target: E, state: 'failed' }),
    c.accept({ target: E, under: E }), a.verdict({ target: E, verdict: 'verified' }));
  const s = U.snapshot(l);
  assert.deepEqual([s.threads, s.payments, s.bonds, s.obligations, s.grants], [{}, [], [], [], {}]);
  assert.equal(U.thread(l, E), null);
});

test('snapshot() is a pure function of the accepted set: every interleaving of every universal vector agrees', () => {
  let s = 12345;
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return s / 4294967296; };
  for (const c of V.universalCases) {
    if (c.profiles) continue;
    for (let round = 0; round < 4; round++) {
      // a random merge that keeps each signer's own order
      const queues = new Map();
      for (const p of c.packets) { const q = queues.get(p.signer) ?? []; q.push(p); queues.set(p.signer, q); }
      const l = U.universe(), live = [...queues.values()];
      while (live.length) { const i = Math.floor(rnd() * live.length); l.add(live[i].shift()); if (!live[i].length) live.splice(i, 1); }
      assert.equal(F.canon(U.snapshot(l)), F.canon(c.snapshot), c.name);
    }
  }
});

test('snapshot() is canonical Frame data whose every hash is a packet the ledger accepted', () => {
  for (const c of V.universalCases) {
    const l = U.universe({ profiles: (c.profiles ?? []).map((n) => V.profiles[n]) });
    for (const p of c.packets) l.add(p);
    const snap = U.snapshot(l), known = new Set(l.packets().map((p) => p.hash));
    assert.doesNotThrow(() => F.canon(snap));
    for (const h of [...Object.keys(snap.threads), ...Object.keys(snap.grants), ...snap.payments.map((x) => x.hash), ...snap.bonds.map((x) => x.hash)]) assert.ok(known.has(h), c.name);
    for (const o of snap.obligations) assert.ok(snap.threads[o.thread] && o.debtor !== o.creditor, c.name);
  }
});

test('ledger views are ordered by signer, not by arrival', () => {
  const claim = F.agent(F.newKey()).claim({ subject: 's', value: 1, evidence: E, falsifier: 'f' });
  const voters = [0, 1, 2, 3].map(() => F.agent(F.newKey()));
  const verdicts = voters.map((v) => v.verdict({ target: F.hashOf(claim), verdict: 'verified' }));
  const one = F.ledger(), two = F.ledger();
  for (const p of [claim, ...verdicts]) one.add(p);
  for (const p of [...verdicts].reverse()) two.add(p);
  two.add(claim);
  assert.deepEqual(one.view(F.hashOf(claim)), two.view(F.hashOf(claim)));
  assert.deepEqual(one.packets(), two.packets());
  const signers = one.view(F.hashOf(claim)).verdicts.map((x) => x.signer);
  assert.deepEqual(signers, [...signers].sort());
});

test('authority: a delegate acts for its principal until the grant is withdrawn, and never without one', () => {
  const [a, b, c] = three();
  const r = a.request({ to: b.signer, action: 'translate' }), h = F.hashOf(r);
  const g = b.grant({ to: c.signer, scope: 'translation' });
  const acc = c.accept({ target: h, under: F.hashOf(g) });
  const l = book(r, g, acc);
  assert.equal(U.thread(l, h).state, 'accepted');
  assert.deepEqual(U.obligations(l, b.signer), [{ owes: 'delivery', debtor: b.signer, creditor: a.signer, thread: h, delivery: null }]);
  assert.deepEqual(U.obligations(l, c.signer), []);                 // the delegate owes nothing in its own name
  assert.equal(l.add(c.correct({ target: F.hashOf(g) })).code, 'CORRECT_NOT_AUTHOR');   // only the grantor can withdraw
  assert.equal(l.add(b.correct({ target: F.hashOf(g) })).code, 'OK');
  assert.equal(U.thread(l, h).state, 'open');
  assert.equal(U.snapshot(l).grants[F.hashOf(g)][0].state, 'withdrawn');
  assert.equal(F.verify(acc, { profiles: [U.UNIVERSAL] }).code, 'OK');   // the delegate's packet is still what it signed
});

test('tally() counts actors, not keys, and only the electorate it is given', () => {
  const [a, b, c] = three();
  const motion = a.claim({ subject: 'motion', value: 'adopt', evidence: E, falsifier: 'a majority votes no' }), m = F.hashOf(motion);
  const g = a.grant({ to: c.signer, scope: 'voting' });
  const l = book(motion, g, b.vote({ target: m, choice: 'no' }), c.vote({ target: m, choice: 'yes', under: F.hashOf(g) }), c.vote({ target: m, choice: 'yes' }));
  assert.deepEqual(U.tally(l, m).count, { yes: 2, no: 1, abstain: 0 });
  assert.deepEqual(U.tally(l, m, [a.signer, b.signer]), { count: { yes: 1, no: 1, abstain: 0 }, voters: { [a.signer]: 'yes', [b.signer]: 'no' }, split: [] });
  assert.deepEqual(U.tally(l, E).count, { yes: 0, no: 0, abstain: 0 });
});

test('data is signed: reordering members is the same packet, changing a value is not', () => {
  const key = F.newKey(), frames = (input) => [[33, null, 'x', input, null, null]];
  const p = F.packet({ key, frames: frames({ a: 1, b: [true, null, 'tab\there'] }), dict: U.UNIVERSAL_HASH });
  const q = { ...p, frames: frames({ b: [true, null, 'tab\there'], a: 1 }) };
  assert.equal(F.verify(q, { profiles: [U.UNIVERSAL] }).hash, F.hashOf(p));
  assert.equal(F.verify({ ...p, frames: frames({ a: 2, b: [true, null, 'tab\there'] }) }, { profiles: [U.UNIVERSAL] }).code, 'BAD_SIG');
  assert.equal(F.isData({ a: [[[[[[[1]]]]]]] }), true);
  assert.equal(F.isData({ a: [[[[[[[[1]]]]]]]] }), false);
  for (const v of [undefined, NaN, Infinity, () => 1, 10n, new Date(), new Map(), [, 1], { a: '\ud800' }]) assert.equal(F.isData(v), false);
});

test('attachments are matched by digest, never by name (SPEC 13.8)', () => {
  const [a] = three(), bytes = Buffer.from('the report');
  const d = a.deliver({ target: E, digest: F.digestOf(bytes), note: 'attached' });
  const payload = JSON.parse(JSON.stringify(F.toPillarPayload([d], 'one delivery', [
    { name: 'report.txt', mime: 'text/plain', bytes: Buffer.from('something else') }, { name: 'decoy.txt', mime: 'text/plain', bytes }])));
  assert.deepEqual(F.fromPillarPayload(payload), [d]);
  const got = F.attachmentFor(payload, d.frames[0][3]);
  assert.equal(got.name, 'decoy.txt');
  assert.equal(Buffer.compare(got.bytes, bytes), 0);
  assert.equal(F.attachmentFor(payload, E), null);
  for (const hostile of [null, {}, { attachments: 'x' }, { attachments: [null, 5, { dataB64: 7 }, { dataB64: '!!!!' }, { dataB64: 'aGVsbG8' }] }]) {
    assert.equal(F.attachmentFor(hostile, F.digestOf(Buffer.from('hello'))), null);
  }
});
