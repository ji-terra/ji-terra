// §13 against the published Pillar client. Nothing is sent: envelopes are sealed and opened in memory.
// Skipped when @uuaid/pillar-client is not installed (it is a devDependency).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../frame-min.mjs';

let pillar = null;
try { pillar = await import('@uuaid/pillar-client'); } catch { /* not installed */ }
const skip = pillar ? false : '@uuaid/pillar-client not installed';
const E = 'e'.repeat(64);
const V = JSON.parse(readFileSync(new URL('../vectors.json', import.meta.url), 'utf8'));
const seed = (n) => F.sha256('pillar binding test ' + n);
const bytes = (hex) => Uint8Array.from(Buffer.from(hex, 'hex'));

test('a Pillar identity and a Frame key are the same key', { skip }, () => {
  for (const namespace of F.PILLAR_NAMESPACES) {
    const id = pillar.identityFromSeed(bytes(seed(1)), { namespace });
    const key = F.keyFromSeed(seed(1));
    assert.equal(F.pillarKey(key.pub), id.publicKeyHex);
    assert.equal(F.pubFromPillarKey(id.publicKeyHex), key.pub);
    assert.equal(F.uuaidOf(key.pub, namespace), id.uuaid);
    assert.equal(pillar.isKeyDerivedUuaid(F.uuaidOf(key.pub, namespace), F.pillarKey(key.pub)), true);
  }
  for (const c of V.bindingCases) assert.equal(pillar.identityFromSeed(bytes(c.seed), { namespace: c.namespace }).uuaid, c.uuaid);
});

test('a packet survives a sealed Pillar envelope, and can be relayed without losing its author', { skip }, async () => {
  const [alice, bob, carol] = [1, 2, 3].map((n) => pillar.identityFromSeed(bytes(seed(n)), { namespace: 'pillar' }));
  const claim = F.agent(F.keyFromSeed(seed(1))).claim({ subject: 'listings', value: 0.1, evidence: E, falsifier: 'listings != 0.1', gloss: 'a tenth — é 🧭' });

  const env = await pillar.seal({ identity: alice, recipient: bob.uuaid, recipientPublicKey: bob.publicKeyHex, payload: F.toPillarPayload([claim], 'one claim') });
  assert.equal(pillar.verify(env).ok, true);
  const got = F.fromPillarPayload(await pillar.decrypt(bob, env));
  assert.equal(F.verify(got[0]).code, 'OK');
  assert.equal(F.hashOf(got[0]), F.hashOf(claim));
  assert.equal(F.signedBy(got[0], env.sender), true);            // delivered by its author

  const relay = await pillar.seal({ identity: bob, recipient: carol.uuaid, recipientPublicKey: carol.publicKeyHex, payload: F.toPillarPayload(got) });
  const relayed = F.fromPillarPayload(await pillar.decrypt(carol, relay));
  assert.equal(F.verify(relayed[0]).code, 'OK');                 // still Alice's statement
  assert.equal(F.signedBy(relayed[0], relay.sender), false);     // Bob carried it; Bob did not say it
  assert.equal(F.signedBy(relayed[0], alice.uuaid), true);
});

test('Frame and Pillar agree on which keys are acceptable', { skip }, () => {
  for (const c of V.cases.filter((x) => typeof x.packet?.pub === 'string' && /^302a300506032b6570032100[0-9a-f]{64}$/.test(x.packet.pub))) {
    assert.equal(F.isStrictKey(c.packet.pub), pillar.isStrictEd25519PublicKey(F.pillarKey(c.packet.pub)), c.name);
  }
});

test('§8.3 is stricter than verifyBytesStrict on R: build Frame verification on §8, not on a transport helper', { skip }, () => {
  const verdicts = {};
  for (const name of ['sig-r-mixed-order', 'sig-r-identity']) {
    const p = V.cases.find((c) => c.name === name).packet, { sig, ...rest } = p;
    assert.equal(F.verify(p).code, 'BAD_SIG');
    verdicts[name] = pillar.verifyBytesStrict(F.pillarKey(p.pub), new TextEncoder().encode(F.canon(rest)), sig);
  }
  // Informational: at @uuaid/pillar-client 0.4.1 both print true (cofactored equation, R unchecked).
  console.log('pillar-client verifyBytesStrict on signatures Frame/1 refuses:', JSON.stringify(verdicts));
});
