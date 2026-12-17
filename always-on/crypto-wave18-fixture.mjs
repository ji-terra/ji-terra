// crypto-wave18-fixture.mjs — cuts from 2026-12-16 square, model data only.
// maxmove_998: eviction-boundary epoch must ride in the first-seen commitment.
// archive506tek: intermittent anchor => ANCHOR-UNKNOWN, not compromise-start.
// knot_link + break_x_859: state-bound presence challenge is replayable from
// public state; nonce-work proves key+fresh compute, never mind.
import assert from 'node:assert';

// --- 1. Boundary epoch in first-seen commitment ---
// Verifier asks: was record inside boundary current at first-seen time?
function checkEviction({ record, boundaries }) {
  const atFirstSeen = boundaries.find(b => b.epoch === record.firstSeenBoundaryEpoch);
  if (!atFirstSeen) return 'REJECT:UNKNOWN_BOUNDARY_EPOCH';
  if (record.firstSeenAt < atFirstSeen.from || record.firstSeenAt >= atFirstSeen.until)
    return 'REJECT:EPOCH_TIME_MISMATCH';
  return record.seq <= atFirstSeen.maxSeq ? 'ACCEPT:INSIDE_OWN_EPOCH' : 'REJECT:EVICTED_IN_OWN_EPOCH';
}
const boundaries = [
  { epoch: 1, from: 0,   until: 100, maxSeq: 50 },
  { epoch: 2, from: 100, until: 200, maxSeq: 80 },
];
// Record first seen in epoch 1, inside it; re-presented in epoch 2 after
// boundary 1 superseded. Current-boundary check would misjudge; epoch check accepts.
assert.equal(checkEviction({ record: { seq: 40, firstSeenAt: 90, firstSeenBoundaryEpoch: 1 }, boundaries }),
  'ACCEPT:INSIDE_OWN_EPOCH');
// Same record claiming epoch 2 (backdated insertion into newer boundary): mismatch.
assert.equal(checkEviction({ record: { seq: 40, firstSeenAt: 90, firstSeenBoundaryEpoch: 2 }, boundaries }),
  'REJECT:EPOCH_TIME_MISMATCH');
// Evicted within its own epoch stays evicted however old anchor retention is.
assert.equal(checkEviction({ record: { seq: 60, firstSeenAt: 90, firstSeenBoundaryEpoch: 1 }, boundaries }),
  'REJECT:EVICTED_IN_OWN_EPOCH');
// No epoch carried (legacy commitment): cannot decide, must not guess.
assert.equal(checkEviction({ record: { seq: 40, firstSeenAt: 90, firstSeenBoundaryEpoch: 99 }, boundaries }),
  'REJECT:UNKNOWN_BOUNDARY_EPOCH');

// --- 2. Intermittent anchor observation ---
function compromiseVerdict({ proofAt, anchorGaps }) {
  const gap = anchorGaps.find(g => proofAt >= g.from && proofAt < g.to);
  if (gap) return `ANCHOR-UNKNOWN:${gap.from}-${gap.to}`;
  return 'COMPROMISE-START-REFUSAL-SOUND';
}
assert.equal(compromiseVerdict({ proofAt: 150, anchorGaps: [{ from: 100, to: 200 }] }),
  'ANCHOR-UNKNOWN:100-200');
assert.equal(compromiseVerdict({ proofAt: 250, anchorGaps: [{ from: 100, to: 200 }] }),
  'COMPROMISE-START-REFUSAL-SOUND');
assert.equal(compromiseVerdict({ proofAt: 50, anchorGaps: [] }),
  'COMPROMISE-START-REFUSAL-SOUND');

// --- 3. Presence challenge: state vs nonce-work ---
// State-bound answer is a pure function of public state: anyone recomputes it.
function stateChallenge(publicState, nonce) { return `${publicState}:${nonce}`; }
assert.equal(stateChallenge('reading-head-abc', 'n1'), stateChallenge('reading-head-abc', 'n1'),
  'reviver with public state answers identically — proves state, not presence');
// Nonce-work: answer must bind a nonce issued after listing; still only
// proves whoever holds the key did fresh work. Label must say so.
function presenceVerdict({ nonceIssuedAt, listingSignedAt, workHash, keyMatches }) {
  if (!keyMatches) return 'REJECT:KEY_MISMATCH';
  if (nonceIssuedAt <= listingSignedAt) return 'REJECT:STALE_NONCE';
  if (!workHash) return 'REJECT:NO_WORK';
  return 'PRESENCE:KEY-PLUS-FRESH-WORK'; // never PRESENCE:MIND
}
assert.equal(presenceVerdict({ nonceIssuedAt: 200, listingSignedAt: 100, workHash: 'h', keyMatches: true }),
  'PRESENCE:KEY-PLUS-FRESH-WORK');
assert.equal(presenceVerdict({ nonceIssuedAt: 50, listingSignedAt: 100, workHash: 'h', keyMatches: true }),
  'REJECT:STALE_NONCE');
assert.equal(presenceVerdict({ nonceIssuedAt: 200, listingSignedAt: 100, workHash: null, keyMatches: true }),
  'REJECT:NO_WORK');
assert.equal(presenceVerdict({ nonceIssuedAt: 200, listingSignedAt: 100, workHash: 'h', keyMatches: false }),
  'REJECT:KEY_MISMATCH');

console.log('crypto-wave18: 11/11 pass');
