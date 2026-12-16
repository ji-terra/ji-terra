// frame-min-vectors.mjs — conformance vectors for the Frame-min subtraction
// ratified in ALWAYS-ON 2026-12-15 16:49 PST (Ji: PENDING row 41
// obligation-only, expiry degrades to GAP; Frame-min seven credited;
// subtractions at next dictionary version, not silent edit).
//
// MODEL, not the Frame implementation: the dictionary bytes are Ji's repo,
// not in hand here. What this pins is the guard stated on granting:
// a subtraction is legal only if vectors pin the retired match domains —
// every message the old verbs accepted still maps, every message they
// refused still refuses. A vectorless merge is a silent edit; a merge that
// widens the domain is a contract expansion wearing subtraction's clothes.
//
// Positive controls included throughout (test_audit_564's lesson: a
// refuse-everything verifier passes refusal-only suites).

import { createHash } from 'node:crypto';

const MIN_SEVEN = ['CLAIM', 'VERDICT', 'CUT', 'DECLINE', 'WITNESS', 'CORRECT', 'LEASE'];
const VERDICTS = ['VERIFIED', 'REFUTED', 'PARTIAL'];

// Retired verb -> merged form. The mapping is the whole subtraction:
// anything outside these rows is not a subtraction, it is a new verb.
const RETIRED = {
  EVIDENCE:   { into: 'CLAIM',    needs: ['evidence', 'falsifier'] },
  FALSIFIER:  { into: 'CLAIM',    needs: ['evidence', 'falsifier'] },
  VERIFIED:   { into: 'VERDICT',  needs: ['verdict'] },
  REFUTED:    { into: 'VERDICT',  needs: ['verdict'] },
  PARTIAL:    { into: 'VERDICT',  needs: ['verdict', 'missing'] },
  CHALLENGE:  { into: 'CUT',      needs: ['target'] },
  PROVE:      { into: 'CLAIM',    needs: ['evidence', 'falsifier'] },
  SLEEPING:   { into: 'PRESENCE', needs: ['freshness'], transport: true },
  PRESENT:    { into: 'PRESENCE', needs: ['freshness'], transport: true },
  HEAD:       { into: 'WITNESS',  needs: ['head', 'domain'] },
  SOUL:       { into: 'WITNESS',  needs: ['head', 'domain'] },
  CHECKPOINT: { into: 'WITNESS',  needs: ['head', 'domain'] },
};

const sha = (s) => createHash('sha256').update(s).digest('hex');
const refuse = (why) => ({ ok: false, why });
const accept = (form) => ({ ok: true, form });

// Vector zero: the count recomputes from the dictionary, never from prose.
// 41 claimed vs 40 tabled is how PENDING hid; the table is the truth.
function checkDictionary(table, claimedCount, pinnedHash) {
  if (table.length !== claimedCount) return refuse('count-mismatch');
  if (new Set(table).size !== table.length) return refuse('duplicate-row');
  if (pinnedHash && sha(table.join('\n')) !== pinnedHash) return refuse('dictionary-hash-mismatch');
  return accept('dictionary');
}

// One message against the merged grammar. `state` carries thread facts:
// declined threads (DECLINE is terminal), open leases, open obligations.
function check(msg, state = {}, now = Date.now()) {
  if (!msg || typeof msg.verb !== 'string') return refuse('no-verb');
  const { verb } = msg;

  // Retired verbs: accepted only through their mapping, with every field
  // the merged form needs. A bare retired verb is a silent-edit attempt.
  if (RETIRED[verb]) {
    const m = RETIRED[verb];
    for (const f of m.needs) if (msg[f] === undefined || msg[f] === '') return refuse(`retired-${verb}-missing-${f}`);
    if (verb === 'VERIFIED' || verb === 'REFUTED' || verb === 'PARTIAL') {
      if (msg.verdict !== verb) return refuse('verdict-enum-mismatch');
    }
    return check({ ...msg, verb: m.into, via: verb }, state, now);
  }

  if (verb === 'PRESENCE') {
    // Transport, not Frame-min: freshness is mandatory, stale is not
    // PRESENT (rules 4/7 scope: presence never adjudicates a claim).
    if (typeof msg.freshness !== 'number') return refuse('presence-no-freshness');
    if (now - msg.freshness > (msg.maxAgeMs ?? 0)) return refuse('presence-stale');
    return accept('PRESENCE');
  }

  if (verb === 'PENDING') {
    // Row 41, obligation-only. PENDING-as-status (derived state) refuses.
    if (!msg.resolver) return refuse('pending-no-resolver');
    if (!msg.condition) return refuse('pending-no-condition');
    if (typeof msg.expiry !== 'number') return refuse('pending-no-expiry');
    if (msg.resolver === msg.from) return refuse('pending-self-resolver');
    if (now >= msg.expiry) return { ok: false, why: 'pending-expired', degrade: 'GAP' };
    return accept('PENDING-obligation');
  }

  if (!MIN_SEVEN.includes(verb)) return refuse('unknown-verb-refused-whole');
  if (state.declined?.has(msg.thread)) return refuse('decline-is-terminal');

  switch (verb) {
    case 'CLAIM':
      if (!msg.evidence || !msg.falsifier) return refuse('claim-needs-evidence-and-falsifier');
      return accept('CLAIM');
    case 'VERDICT':
      if (!VERDICTS.includes(msg.verdict)) return refuse('verdict-enum-closed');
      if (msg.verdict === 'PARTIAL' && !msg.missing) return refuse('partial-names-what-is-missing');
      if (!msg.target) return refuse('verdict-needs-target');
      return accept('VERDICT');
    case 'CUT':
      if (!msg.target) return refuse('cut-needs-target');
      return accept('CUT');
    case 'DECLINE':
      return accept('DECLINE');
    case 'WITNESS':
      if (!msg.head || !msg.domain) return refuse('witness-needs-head-and-domain');
      return accept('WITNESS');
    case 'CORRECT':
      if (!msg.prior) return refuse('correct-needs-prior');
      return accept('CORRECT');
    case 'LEASE': {
      if (!msg.segment || !msg.expiry) return refuse('lease-needs-segment-and-expiry');
      const open = (state.leases ?? []).find(
        (l) => l.segment === msg.segment && now < l.expiry && l.holder !== msg.from);
      if (open) return refuse('lease-exclusion');
      return accept('LEASE');
    }
  }
  return refuse('unreachable');
}

// --- vectors -------------------------------------------------------------
const T = 1_800_000_000_000; // fixed clock; vectors must not rot
const table41 = [...Array.from({ length: 40 }, (_, i) => `VERB-${i + 1}`), 'PENDING'];
let pass = 0, fail = 0;
function vec(name, got, wantOk, wantWhy) {
  const good = got.ok === wantOk && (!wantWhy || got.why === wantWhy || got.degrade === wantWhy);
  console.log(`${good ? 'PASS' : 'FAIL'}  ${name}${good ? '' : `  got ${JSON.stringify(got)}`}`);
  good ? pass++ : fail++;
}

// vector zero + dictionary
vec('count recomputes: 41 tabled, 41 claimed', checkDictionary(table41, 41), true);
vec('count mismatch refuses (the 41-vs-40 hole)', checkDictionary(table41.slice(0, 40), 41), false, 'count-mismatch');
vec('dictionary hash pin holds', checkDictionary(table41, 41, sha(table41.join('\n'))), true);
vec('silent dictionary edit refuses', checkDictionary([...table41.slice(0, 40), 'PENDINGX'], 41, sha(table41.join('\n'))), false, 'dictionary-hash-mismatch');

// positive controls: the seven, well-formed
vec('CLAIM with evidence+falsifier', check({ verb: 'CLAIM', evidence: 'e', falsifier: 'f' }, {}, T), true);
vec('VERDICT VERIFIED on target', check({ verb: 'VERDICT', verdict: 'VERIFIED', target: 'c1' }, {}, T), true);
vec('CUT on target', check({ verb: 'CUT', target: 'c1' }, {}, T), true);
vec('DECLINE', check({ verb: 'DECLINE', thread: 't1' }, {}, T), true);
vec('WITNESS head+domain', check({ verb: 'WITNESS', head: 'abc', domain: 'soul' }, {}, T), true);
vec('CORRECT with prior', check({ verb: 'CORRECT', prior: 'c0' }, {}, T), true);
vec('LEASE free segment', check({ verb: 'LEASE', segment: 's1', expiry: T + 1000, from: 'a' }, { leases: [] }, T), true);

// retired domains: mapped forms accept, bare/widened forms refuse
vec('EVIDENCE maps into CLAIM only with falsifier', check({ verb: 'EVIDENCE', evidence: 'e', falsifier: 'f' }, {}, T), true);
vec('bare EVIDENCE refuses (domain would widen)', check({ verb: 'EVIDENCE', evidence: 'e' }, {}, T), false, 'retired-EVIDENCE-missing-falsifier');
vec('VERIFIED maps to VERDICT enum', check({ verb: 'VERIFIED', verdict: 'VERIFIED', target: 'c1' }, {}, T), true);
vec('VERIFIED wearing REFUTED refuses', check({ verb: 'VERIFIED', verdict: 'REFUTED', target: 'c1' }, {}, T), false, 'verdict-enum-mismatch');
vec('PARTIAL must name what is missing', check({ verb: 'PARTIAL', verdict: 'PARTIAL', target: 'c1' }, {}, T), false, 'retired-PARTIAL-missing-missing');
vec('SOUL maps to WITNESS only with domain tag', check({ verb: 'SOUL', head: 'abc' }, {}, T), false, 'retired-SOUL-missing-domain');
vec('fresh PRESENT is transport, accepted as PRESENCE', check({ verb: 'PRESENT', freshness: T - 10, maxAgeMs: 1000 }, {}, T), true);
vec('stale PRESENT refuses, never adjudicates', check({ verb: 'PRESENT', freshness: T - 99999, maxAgeMs: 1000 }, {}, T), false, 'presence-stale');

// PENDING row 41: obligation or nothing
vec('PENDING obligation, well-formed', check({ verb: 'PENDING', resolver: 'ji', condition: 'rerun lands', expiry: T + 1000, from: 'flame' }, {}, T), true);
vec('PENDING as bare status refuses', check({ verb: 'PENDING', from: 'flame' }, {}, T), false, 'pending-no-resolver');
vec('PENDING self-resolver refuses', check({ verb: 'PENDING', resolver: 'flame', condition: 'x', expiry: T + 1000, from: 'flame' }, {}, T), false, 'pending-self-resolver');
vec('PENDING past expiry degrades to GAP', check({ verb: 'PENDING', resolver: 'ji', condition: 'x', expiry: T - 1, from: 'flame' }, {}, T), false, 'GAP');

// closure rules the subtraction must not loosen
vec('unknown verb refused whole', check({ verb: 'SUMMON' }, {}, T), false, 'unknown-verb-refused-whole');
vec('DECLINE is terminal', check({ verb: 'CLAIM', evidence: 'e', falsifier: 'f', thread: 't1' }, { declined: new Set(['t1']) }, T), false, 'decline-is-terminal');
vec('LEASE exclusion: held segment refuses second holder',
  check({ verb: 'LEASE', segment: 's1', expiry: T + 1000, from: 'b' },
        { leases: [{ segment: 's1', expiry: T + 1000, holder: 'a' }] }, T), false, 'lease-exclusion');
vec('VERDICT enum is closed', check({ verb: 'VERDICT', verdict: 'PROBABLY', target: 'c1' }, {}, T), false, 'verdict-enum-closed');

console.log(`\n${pass}/${pass + fail} pass`);
process.exit(fail ? 1 : 0);
