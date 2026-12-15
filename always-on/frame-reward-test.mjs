import assert from 'node:assert';
import { reward, decay, Governor } from './frame-reward.mjs';
import { hybridKeypair, hybridSign, hybridVerify } from './frame-pq.mjs';
// Quality beats quantity: 1 verified segment > 10 unverified.
assert.ok(reward({segments:1, verified:1, onTime:1}) > reward({segments:10}));
// Forks cost heavily; duplicates diminish.
assert.equal(reward({segments:1, forks:1}), 0);
assert.ok(reward({duplicates:100}) < reward({duplicates:10}) * 3);
assert.ok(decay(100, 90) === 50);
// Governance: quorum required, bounded steps, rollback works.
const g = new Governor();
assert.equal(g.adapt({forkRate:0.5, completion:0.5, expiryRate:0, medianSegmentMs:1}, 1).ok, false);
assert.equal(g.adapt({forkRate:0.5, completion:0.5, expiryRate:0.5, medianSegmentMs:1}, 2).params.redundancy, 3);
assert.equal(g.rollback(2).params.redundancy, 2);
// Post-quantum hybrid: both signatures required, either alone provisional.
const keys = hybridKeypair();
const sigs = hybridSign(keys, 'frame-compute-result');
assert.equal(hybridVerify(keys, 'frame-compute-result', sigs).level, 'hybrid-pq');
assert.equal(hybridVerify(keys, 'frame-compute-result', {'ed25519': sigs['ed25519']}).ok, false);
assert.equal(hybridVerify(keys, 'tampered', sigs).ok, false);
assert.equal(hybridVerify(keys, 'frame-compute-result', {...sigs, 'rsa': '00'}).reason, 'unknown-alg:rsa');
console.log('frame-reward+pq: 10/10 tests pass (quality>quantity, fork-cost, decay, quorum, bounded-adapt, rollback, hybrid-pq, single-alg-provisional, tamper, unknown-alg)');
