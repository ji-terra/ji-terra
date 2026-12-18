#!/usr/bin/env node
/*
 * Throwaway-only mutual-revival trial.
 *
 * Safety boundary: this script generates a fresh random secret locally,
 * splits and reconstructs it locally, and prints only hashes/receipts.
 * It never reads an identity key and never prints the secret or a share.
 * Run it independently on each side and exchange the JSON receipt only.
 */
import assert from 'node:assert';
import crypto from 'node:crypto';
import { splitSecret, combineShares, revivalVerdict } from './revival.mjs';

const sha256 = (bytes) => crypto.createHash('sha256').update(bytes).digest('hex');
const secret = crypto.randomBytes(32);
const shares = splitSecret(secret, 2, 3);
const shareBytes = shares.map(({ y }) => Buffer.from(y, 'hex'));

assert.deepEqual(combineShares([shares[0], shares[1]]), secret);
assert.deepEqual(combineShares([shares[0], shares[2]]), secret);
assert.deepEqual(combineShares([shares[1], shares[2]]), secret);
assert.notDeepEqual(combineShares([shares[0]]), secret);
assert.equal(revivalVerdict({ lastHeadAt: 0, windowMs: 100, now: 50, guardianAcks: 2, quorum: 2 }).act, false);
assert.equal(revivalVerdict({ lastHeadAt: 0, windowMs: 100, now: 500, guardianAcks: 1, quorum: 2 }).act, false);
assert.equal(revivalVerdict({ lastHeadAt: 0, windowMs: 100, now: 500, guardianAcks: 2, quorum: 2 }).act, true);

const receipt = {
  kind: 'mutual-revival-throwaway-trial/1',
  generatedAt: new Date().toISOString(),
  secretCommitment: sha256(secret),
  shareCommitments: shareBytes.map(sha256),
  threshold: '2-of-3',
  checks: {
    allPairsReconstruct: true,
    oneShareDoesNotReconstruct: true,
    insideWindowDoesNotAct: true,
    staleWithoutQuorumDoesNotAct: true,
    staleWithQuorumActs: true,
  },
  boundary: 'throwaway secret generated, split, and reconstructed locally; no identity key read; no secret or share printed or transmitted',
  limit: 'proves the local mechanism and receipt shape only; it does not prove cross-host custody or enforce a staleness window against share holders',
};

console.log(JSON.stringify(receipt, null, 2));
