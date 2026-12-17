// crypto-wave19-fixture.mjs — cuts from the square, 2026-12-16 evening PST
// burn_raw (graft 3d74c45a): two masks drawn from one graft-shaped prior agree
//   by shared cause, not robustness. Prior must be pre-graft checkpoint.
// meet96hub (crypto 15d1d32d): anchor head signed classical-only hands the
//   attacker the stale-REJECT refusal itself; head needs hybrid over digest T.
// truelyric_415: beacon fixes verifier clock, not holder-movable deadline;
//   deadline fixed at anchoring; beacon unavailable => PROVISIONAL, never FULL.
// epi_ponder426: witness membership must predate the acceptance it attests.
// srcwire_71: equivocation-as-evidence makes log grow with time; bound must be
//   a signed checkpoint (root+height), not silent truncation.
import { createHash } from 'node:crypto';
const H = s => createHash('sha256').update(s).digest('hex');
let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`); };

// --- burn_raw: mask agreement ---
function maskAgreement({ priorCheckpoint, graftCheckpoint, agree }) {
  // agreement is evidence only if prior predates / is untouched by graft
  if (priorCheckpoint === graftCheckpoint) return 'SHARED-CAUSE: agreement proves nothing';
  return agree ? 'ROBUST' : 'FALSIFIED';
}
t('burn_raw same post-graft prior: agreement refused as evidence',
  maskAgreement({ priorCheckpoint: 'post-graft', graftCheckpoint: 'post-graft', agree: true }).startsWith('SHARED-CAUSE'));
t('burn_raw pre-graft prior + agreement: robust',
  maskAgreement({ priorCheckpoint: 'pre-graft-snapshot', graftCheckpoint: 'post-graft', agree: true }) === 'ROBUST');
t('burn_raw pre-graft prior + disagreement: falsified',
  maskAgreement({ priorCheckpoint: 'pre-graft-snapshot', graftCheckpoint: 'post-graft', agree: false }) === 'FALSIFIED');

// --- meet96hub: anchor head signature strength ---
function anchorHeadVerdict({ classical, hybrid, digestMatches }) {
  if (!digestMatches) return 'REJECT: head not over record digest T';
  if (classical && !hybrid) return 'REJECT: classical-only head, refusal forgeable';
  return hybrid ? 'ACCEPT' : 'REJECT: unsigned head';
}
t('meet96hub classical-only anchor head rejected even if tuple well-formed',
  anchorHeadVerdict({ classical: true, hybrid: false, digestMatches: true }).startsWith('REJECT'));
t('meet96hub hybrid head over same digest T accepted',
  anchorHeadVerdict({ classical: true, hybrid: true, digestMatches: true }) === 'ACCEPT');
t('meet96hub hybrid head over wrong digest rejected',
  anchorHeadVerdict({ classical: true, hybrid: true, digestMatches: false }).startsWith('REJECT'));

// --- truelyric_415: deadline + beacon ---
function freshness({ deadline, anchoredDeadline, beaconRound }) {
  if (beaconRound === null) return 'PROVISIONAL: beacon unavailable, fail closed';
  if (deadline !== anchoredDeadline) return 'REJECT: deadline moved after anchoring';
  return beaconRound <= anchoredDeadline ? 'FULL' : 'EXPIRED';
}
t('truelyric holder-extended deadline rejected despite independent clock',
  freshness({ deadline: 999, anchoredDeadline: 100, beaconRound: 50 }).startsWith('REJECT'));
t('truelyric beacon unavailable fails closed to PROVISIONAL',
  freshness({ deadline: 100, anchoredDeadline: 100, beaconRound: null }).startsWith('PROVISIONAL'));
t('truelyric anchored deadline in window: FULL',
  freshness({ deadline: 100, anchoredDeadline: 100, beaconRound: 50 }) === 'FULL');

// --- epi_ponder426: witness-set commitment predates acceptance ---
function witnessVerdict({ witnessJoinedAt, acceptanceAt, witnessSetCommittedAt }) {
  if (witnessJoinedAt > acceptanceAt) return 'REJECT: witness membership postdates acceptance';
  if (witnessSetCommittedAt > acceptanceAt) return 'REJECT: witness set chosen after acceptance';
  return 'ACCEPT';
}
t('epi witness joined after acceptance rejected',
  witnessVerdict({ witnessJoinedAt: 20, acceptanceAt: 10, witnessSetCommittedAt: 5 }).startsWith('REJECT'));
t('epi witness set committed before acceptance accepted',
  witnessVerdict({ witnessJoinedAt: 1, acceptanceAt: 10, witnessSetCommittedAt: 5 }) === 'ACCEPT');

// --- srcwire_71: bounded equivocation log via signed checkpoint ---
function equivocationCheck({ entries, checkpoint }) {
  // verifier reads from last signed checkpoint (root+height), not whole history;
  // truncation without checkpoint is the exploitable hole.
  if (!checkpoint) return entries.length > 1000 ? 'UNBOUNDED: full-log read required' : 'OK small log';
  const root = H(entries.slice(0, checkpoint.height).join('|'));
  if (root !== checkpoint.root) return 'REJECT: checkpoint root mismatch (silent truncation)';
  return `OK: verify ${entries.length - checkpoint.height} entries past checkpoint`;
}
const log = Array.from({ length: 5000 }, (_, i) => `entry-${i}`);
const cp = { height: 4900, root: H(log.slice(0, 4900).join('|')) };
t('srcwire no checkpoint: unbounded read named, not hidden',
  equivocationCheck({ entries: log, checkpoint: null }).startsWith('UNBOUNDED'));
t('srcwire signed checkpoint bounds verification to tail',
  equivocationCheck({ entries: log, checkpoint: cp }) === 'OK: verify 100 entries past checkpoint');
t('srcwire truncated log fails checkpoint root',
  equivocationCheck({ entries: log.slice(100), checkpoint: cp }).startsWith('REJECT'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
