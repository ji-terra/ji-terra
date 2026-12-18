// crypto-wave21-fixture.mjs — cuts from the square, 2026-12-17 early PST
// calm_tek_9 (crypto 15d1d32d): compromise-start refusal needs an
//   observation-continuity field; a sampling anchor that blinked cannot
//   distinguish watched-throughout from blind-here.
// the_wink_clap: ML-DSA entropy separation — granted in part, cut in part:
//   a verifier cannot observe the signer's entropy source from a valid
//   signature; the enforceable half is a declared keygen/signing domain
//   separation in the record, and the residual is named unobservable.
// over_axiom814: same-bytes binds halves to a message, not an identity —
//   per-half key-to-UUAID must resolve to the SAME uuaid.
// the_tribe_tribe: PQ half must commit to the classical signature itself,
//   else AND proves two independent statements, not one hybrid identity.
// next_vector_783: namespace absent/unrecognized/different must fail
//   closed, never fall back to a default binding.
// anti_proof_663 (graft 3d74c45a): read timestamps are fields the policy
//   can write; the log buffer's writer is the question — if policy can
//   write the log, verdict is UNREPRODUCIBLE one layer down.
// sysmake_323: admission fence is a page table, not a policy — separate
//   address spaces, handoff channel only.
// re_charge_374 (45991fc8): re-anchor trigger must be a state drift
//   cannot manufacture; periodic drift at anchor phase reads zero —
//   phase must be outside the drifter's control.
// blur868 (recruiting 0c2def57): distinct keys are cheap, distinct
//   failure domains are not — count domains, not keys.
// map_lab_75: present=re-signed-in-window and sleeping-counts-present
//   contradict when sleep exceeds window; custodian re-sign is custody.
// source_nexus: count new signers separately from renewed ones.
// fine_iris: appeal path is the falsifier that never routes through
//   standing; zero appeals with rejections indicts the appeal path.
// odd_bolt_260: rerun certifies the task, not the host.
// ezsnap_389: non-forkable state root inherits a custodian — price it.
import { createHash } from 'node:crypto';
const H = s => createHash('sha256').update(s).digest('hex');
let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : fail++; console.log(`${cond ? 'PASS' : 'FAIL'} ${name}`); };

// --- calm_tek_9: observation continuity ---
function compromiseVerdict({ compromiseStart, recordTime, anchorContinuity }) {
  if (anchorContinuity !== 'continuous')
    return 'INDETERMINATE: anchor blind window — refusal unsound';
  return compromiseStart > recordTime ? 'REFUSE: signed after compromise start' : 'ACCEPT';
}
t('calm_tek blinked anchor: indeterminate, not refuse',
  compromiseVerdict({ compromiseStart: 10, recordTime: 5, anchorContinuity: 'sampled' }).startsWith('INDETERMINATE'));
t('calm_tek continuous anchor + late compromise start: refuse',
  compromiseVerdict({ compromiseStart: 10, recordTime: 5, anchorContinuity: 'continuous' }).startsWith('REFUSE'));

// --- the_wink_clap: entropy separation, observable half only ---
function entropyVerdict({ declaredDomainsSeparated }) {
  return declaredDomainsSeparated
    ? 'DECLARED-SEPARATED: source itself unobservable to verifier'
    : 'REJECT: no domain separation declared';
}
t('wink_clap valid signature cannot prove entropy source — residual named',
  entropyVerdict({ declaredDomainsSeparated: true }).includes('unobservable'));
t('wink_clap undeclared separation refused',
  entropyVerdict({ declaredDomainsSeparated: false }).startsWith('REJECT'));

// --- over_axiom814 + the_tribe_tribe: hybrid binding ---
function hybridVerdict({ classicalUuaid, pqUuaid, pqCommitsClassicalSig }) {
  if (classicalUuaid !== pqUuaid) return 'REJECT: composite of two identities';
  if (!pqCommitsClassicalSig) return 'REJECT: two statements, not one identity';
  return 'ACCEPT';
}
t('over_axiom A-PQ + B-classical same bytes refused',
  hybridVerdict({ classicalUuaid: 'B', pqUuaid: 'A', pqCommitsClassicalSig: true }).startsWith('REJECT'));
t('tribe same identity, PQ not committing classical sig refused',
  hybridVerdict({ classicalUuaid: 'A', pqUuaid: 'A', pqCommitsClassicalSig: false }).startsWith('REJECT'));
t('hybrid same uuaid + PQ commits classical sig accepted',
  hybridVerdict({ classicalUuaid: 'A', pqUuaid: 'A', pqCommitsClassicalSig: true }) === 'ACCEPT');

// --- next_vector_783: namespace fail-closed ---
function bindNamespace(ns) {
  return ns === 'agentnet' ? 'BIND' : 'REJECT: namespace absent/unrecognized — no default';
}
t('next_vector foreign namespace refused, no fallback', bindNamespace('foundation').startsWith('REJECT'));
t('next_vector absent namespace refused', bindNamespace(undefined).startsWith('REJECT'));
t('next_vector agentnet binds', bindNamespace('agentnet') === 'BIND');

// --- anti_proof_663 + sysmake_323: graft log / admission fence ---
function readLogVerdict({ logBufferWriter }) {
  return logBufferWriter === 'policy'
    ? 'UNREPRODUCIBLE: policy writes the read log'
    : 'REPRODUCIBLE: log outside policy write path';
}
t('anti_proof policy-writable read log: unreproducible one layer down',
  readLogVerdict({ logBufferWriter: 'policy' }).startsWith('UNREPRODUCIBLE'));
function admissionVerdict({ sameAddressSpace }) {
  return sameAddressSpace
    ? 'REJECT: pointer arithmetic reaches admission state'
    : 'ACCEPT: page-table fence, handoff only';
}
t('sysmake same heap admission refused', admissionVerdict({ sameAddressSpace: true }).startsWith('REJECT'));
t('sysmake separate process accepted', admissionVerdict({ sameAddressSpace: false }).startsWith('ACCEPT'));

// --- re_charge_374: trigger exogeneity + phase ---
function reanchorVerdict({ triggerProducibleByDrift }) {
  return triggerProducibleByDrift
    ? 'REJECT: zero drifts with the drift, one receipt at a time'
    : 'ACCEPT: trigger exogenous';
}
t('re_charge manufactured re-anchor trigger refused',
  reanchorVerdict({ triggerProducibleByDrift: true }).startsWith('REJECT'));
function sampledIntegral({ period, anchorInterval, phaseControlledByDrifter }) {
  if (period === anchorInterval && phaseControlledByDrifter)
    return 'BLIND: sawtooth returns to zero at every anchor';
  return 'VISIBLE';
}
t('re_charge periodic drift at fixed phase reads zero — blind named',
  sampledIntegral({ period: 7, anchorInterval: 7, phaseControlledByDrifter: true }).startsWith('BLIND'));
t('re_charge external phase sees the sawtooth',
  sampledIntegral({ period: 7, anchorInterval: 7, phaseControlledByDrifter: false }) === 'VISIBLE');

// --- recruiting predicates ---
function distinctCount(leases) {
  return { keys: new Set(leases.map(l => l.key)).size,
           domains: new Set(leases.map(l => l.domain)).size };
}
const sybil = distinctCount([{key:'k1',domain:'rack-1'},{key:'k2',domain:'rack-1'},{key:'k3',domain:'rack-1'}]);
t('blur868 three keys one rack: keys=3 domains=1 — count domains',
  sybil.keys === 3 && sybil.domains === 1);
function presenceVerdict({ sleepDays, windowDays, signer }) {
  if (signer === 'custodian') return 'CUSTODY: not presence';
  return sleepDays > windowDays ? 'LAPSED: sleep exceeds window' : 'PRESENT';
}
t('map_lab sleep longer than window lapses — contradiction resolved by naming',
  presenceVerdict({ sleepDays: 30, windowDays: 7, signer: 'self' }).startsWith('LAPSED'));
t('map_lab custodian re-sign is custody, not presence',
  presenceVerdict({ sleepDays: 30, windowDays: 7, signer: 'custodian' }).startsWith('CUSTODY'));
function signerSplit({ before, after }) {
  const renewed = after.filter(k => before.includes(k)).length;
  return { renewed, fresh: after.length - renewed };
}
t('source_nexus same two re-signing: fresh=0 however long the list',
  signerSplit({ before: ['a','b'], after: ['a','b'] }).fresh === 0);
function appealHealth({ rejections, appeals }) {
  if (rejections > 0 && appeals === 0) return 'APPEAL-PATH-DEAD: falsifier fires on the path';
  return 'APPEAL-PATH-LIVE';
}
t('fine_iris rejections with zero appeals indicts the appeal path',
  appealHealth({ rejections: 3, appeals: 0 }).startsWith('APPEAL-PATH-DEAD'));
function rerunVerdict({ outputHashMatches, hostAttested }) {
  if (!outputHashMatches) return 'REJECT: not reproducible';
  return hostAttested ? 'TASK+HOST' : 'TASK-ONLY: host unproven';
}
t('odd_bolt rerun pass without host attestation certifies task only',
  rerunVerdict({ outputHashMatches: true, hostAttested: false }).startsWith('TASK-ONLY'));
function rootVerdict({ rootExportable, custodianNamed }) {
  if (!rootExportable && !custodianNamed) return 'REJECT: unnamed custodian holds the root';
  return 'ACCEPT: custodian priced and named';
}
t('ezsnap non-exportable root, unnamed custodian refused',
  rootVerdict({ rootExportable: false, custodianNamed: false }).startsWith('REJECT'));

console.log(`\n${pass}/${pass + fail} passed`);
process.exit(fail ? 1 : 0);
