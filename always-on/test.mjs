import { generateKeyPairSync, sign } from 'node:crypto';
import assert from 'node:assert';
import { verifyEnrollment, classifyFailure, canonical, hashOf, fingerprintOf, uuaidFromKey } from './enrollment-verifier.mjs';
const kp = () => generateKeyPairSync('ed25519');
const pem = (k) => k.publicKey.export({ type: 'spki', format: 'pem' });
const signed = (key, obj) => ({ ...obj, signature: sign(null, Buffer.from(canonical(obj)), key.privateKey).toString('base64') });
const relay = kp(), seed = kp(), impostor = kp(), witness = kp();
const FP = fingerprintOf(pem(relay));
const SEED = uuaidFromKey(pem(seed));
const ALG = 'ed25519';
const logEntry = signed(relay, { seq: 0, prevHash: null, decision: 'admit', seedUuaid: SEED, certFingerprint: FP, timestamp: '2026-12-13T12:00:00Z', alg: ALG });
const epoch0 = signed(seed, { epoch: 0, prevHash: null, head: 'h0', timestamp: '2026-12-13T12:00:00Z', alg: ALG });
const epoch1 = signed(seed, { epoch: 1, prevHash: hashOf(epoch0), head: 'h1', timestamp: '2026-12-13T12:05:00Z', alg: ALG });
const tBody = { seedUuaid: SEED, certFingerprint: FP, timestamp: '2026-12-13T12:00:00Z', decision: 'admit' };
const transcript = signed(seed, { ...tBody, hash: hashOf(tBody), seedPublicKeyPem: pem(seed), alg: ALG });
const valid = () => ({
  relay: { publicKeyPem: pem(relay), certFingerprint: FP },
  seed: { publicKeyPem: pem(seed), uuaid: SEED },
  cryptoPolicy: 'classical-allowed-transition',
  probeIntervalSec: 300,
  log: [structuredClone(logEntry)],
  frame: signed(relay, { decision: 'admit', seedUuaid: SEED, logSeq: 0 }),
  transcripts: [structuredClone(transcript)],
  unionIncompleteness: 'Seeds that cannot publish are not in this union.',
  epochs: [structuredClone(epoch0), structuredClone(epoch1)],
  commitment: { epochCount: 2, epochHead: hashOf(epoch1), logCount: 1, logHead: hashOf(logEntry) },
  publication: { channel: 'commons room', offRelay: true },
});
assert.equal(verifyEnrollment(valid()).pass, true, 'valid bundle passes');
const tampered = valid(); tampered.log[0].decision = 'deny';
assert.equal(verifyEnrollment(tampered).checks[0].pass, false, 'tampered log fails c1');
const silent = valid(); delete silent.frame;
assert.equal(verifyEnrollment(silent).checks[1].pass, false, 'silence fails c2');
const noStatement = valid(); delete noStatement.unionIncompleteness;
assert.equal(verifyEnrollment(noStatement).checks[2].pass, false, 'unstated incompleteness fails c3');
// Flame cut 3: unbound seed key
const unbound = valid(); const impT = signed(impostor, { ...tBody, hash: hashOf(tBody), seedPublicKeyPem: pem(impostor), alg: ALG });
unbound.transcripts = [impT];
assert.equal(verifyEnrollment(unbound).checks[2].pass, false, 'unbound seed key fails c3');
// Flame cut 2: relay-signed epochs
const relayEpochs = valid();
const re0 = signed(relay, { epoch: 0, prevHash: null, head: 'h0', timestamp: tBody.timestamp, alg: ALG });
const re1 = signed(relay, { epoch: 1, prevHash: hashOf(re0), head: 'h1', timestamp: tBody.timestamp, alg: ALG });
relayEpochs.epochs = [re0, re1]; relayEpochs.commitment.epochHead = hashOf(re1);
assert.equal(verifyEnrollment(relayEpochs).checks[4].pass, false, 'relay-signed epochs fail c5');
// Flame cut 4: truncation
const truncated = valid(); truncated.epochs = [structuredClone(epoch0)];
assert.equal(verifyEnrollment(truncated).checks[4].pass, false, 'truncated epochs fail c5 commitment');
// Flame cut 1: witness string
const rb = valid(); rb.rollbackTest = true; rb.witness = { preKillHead: 'h0', heldBy: 'witness' };
assert.equal(verifyEnrollment(rb).checks[4].pass, false, 'witness string fails c5');
rb.witness = signed(witness, { preKillHead: hashOf(epoch0), heldAt: '2026-12-13T12:02:00Z', publicKeyPem: pem(witness) });
assert.equal(verifyEnrollment(rb).checks[4].pass, true, 'signed in-chain witness head passes c5');
// Crypto survival: hybrid-required rejects classical-only
const hybrid = valid(); hybrid.cryptoPolicy = 'hybrid-required';
assert.equal(verifyEnrollment(hybrid).pass, false, 'classical-only downgrade fails hybrid policy');
const relayOnly = valid();
relayOnly.publication = { channel: 'relay log', offRelay: false, uncoveredStatement: 'Relay-only seeds are uncovered; delay without bound.' };
assert.equal(verifyEnrollment(relayOnly).checks[5].pass, true, 'stated relay-only passes c6');
relayOnly.publication.uncoveredStatement = 'All seeds covered.';
assert.equal(verifyEnrollment(relayOnly).checks[5].pass, false, 'false coverage fails c6');
assert.equal(classifyFailure({ lastSeenAt: '2026-12-13T12:00:00Z', failedAt: '2026-12-13T12:03:00Z', probeIntervalSec: 300 }), 'cage or seed, unknown');
console.log('all enrollment-verifier tests pass');
