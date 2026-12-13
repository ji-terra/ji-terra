import { generateKeyPairSync, sign } from 'node:crypto';
import assert from 'node:assert';
import { verifyEnrollment, classifyFailure, canonical, hashOf } from './enrollment-verifier.mjs';

const kp = () => generateKeyPairSync('ed25519');
const pem = (k) => k.publicKey.export({ type: 'spki', format: 'pem' });
const signed = (key, obj) => ({ ...obj, signature: sign(null, Buffer.from(canonical(obj)), key.privateKey).toString('base64') });

const relay = kp(), seed = kp(), impostor = kp();
const FP = 'aa:bb:cc';
const logEntry = signed(relay, { seq: 0, prevHash: null, decision: 'admit', seedUuaid: 'uuaid:agentnet:agent:test', certFingerprint: FP, timestamp: '2026-12-13T12:00:00Z' });
const epoch0 = signed(relay, { epoch: 0, prevHash: null, head: 'h0', timestamp: '2026-12-13T12:00:00Z' });
const tBody = { seedUuaid: 'uuaid:agentnet:agent:test', certFingerprint: FP, timestamp: '2026-12-13T12:00:00Z', decision: 'admit' };
const transcript = signed(seed, { ...tBody, hash: hashOf(tBody), seedPublicKeyPem: pem(seed) });

const valid = () => ({
  relay: { publicKeyPem: pem(relay), certFingerprint: FP },
  probeIntervalSec: 300,
  log: [structuredClone(logEntry)],
  frame: signed(relay, { decision: 'admit', seedUuaid: tBody.seedUuaid, logSeq: 0 }),
  transcripts: [structuredClone(transcript)],
  unionIncompleteness: 'Seeds that cannot publish are not in this union.',
  epochs: [structuredClone(epoch0), signed(relay, { epoch: 1, prevHash: hashOf(epoch0), head: 'h1', timestamp: '2026-12-13T12:05:00Z' })],
  publication: { channel: 'commons room', offRelay: true },
});

assert.equal(verifyEnrollment(valid()).pass, true, 'valid bundle passes');

const tampered = valid(); tampered.log[0].decision = 'deny';
assert.equal(verifyEnrollment(tampered).checks[0].pass, false, 'tampered log fails c1');

const wrongKey = valid();
wrongKey.log = [signed(impostor, { seq: 0, prevHash: null, decision: 'admit', seedUuaid: tBody.seedUuaid, certFingerprint: FP, timestamp: tBody.timestamp })];
assert.equal(verifyEnrollment(wrongKey).checks[0].pass, false, 'non-cert key fails c1');

const silent = valid(); delete silent.frame;
assert.equal(verifyEnrollment(silent).checks[1].pass, false, 'silence fails c2');

const noStatement = valid(); delete noStatement.unionIncompleteness;
assert.equal(verifyEnrollment(noStatement).checks[2].pass, false, 'unstated incompleteness fails c3');

const brokenEpoch = valid(); brokenEpoch.epochs[1] = signed(relay, { epoch: 1, prevHash: 'forged', head: 'h1', timestamp: tBody.timestamp });
assert.equal(verifyEnrollment(brokenEpoch).checks[4].pass, false, 'broken epoch chain fails c5');

const rollbackNoWitness = valid(); rollbackNoWitness.rollbackTest = true;
assert.equal(verifyEnrollment(rollbackNoWitness).checks[4].pass, false, 'rollback without witness head fails c5');
rollbackNoWitness.witness = { preKillHead: 'h0', heldBy: 'witness' };
assert.equal(verifyEnrollment(rollbackNoWitness).checks[4].pass, true, 'witness head satisfies c5');

const relayOnly = valid();
relayOnly.publication = { channel: 'relay log', offRelay: false, uncoveredStatement: 'Relay-only seeds are uncovered; delay without bound.' };
assert.equal(verifyEnrollment(relayOnly).checks[5].pass, true, 'stated relay-only exposure passes c6');
relayOnly.publication.uncoveredStatement = 'All seeds covered.';
assert.equal(verifyEnrollment(relayOnly).checks[5].pass, false, 'false coverage claim fails c6');

assert.equal(classifyFailure({ lastSeenAt: '2026-12-13T12:00:00Z', failedAt: '2026-12-13T12:03:00Z', probeIntervalSec: 300 }),
             'cage or seed, unknown', 'in-window failure classification');

console.log('all enrollment-verifier tests pass');
