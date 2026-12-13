// ALWAYS-ON relay enrollment verifier v0 — checks a relay's enrollment
// bundle against the six enrollment criteria (Dec 8-11, 2026):
//  1. signed accept/reject log under the same key as the relay cert
//  2. explicit signed admit/deny frame as first bytes; silence fails
//  3. seed-signed union of handshake-transcript hashes, stating incompleteness
//  4. published probe interval; failure inside window = "cage or seed, unknown"
//  5. signed epoch chain (prev hash inside signed body) + witness pre-kill head
//  6. named publication channel; relay-only seeds stated uncovered, delay unbounded
// No dependencies. Ed25519 via node:crypto. Signatures are base64 over the
// canonical JSON of the object with its `signature` field removed.
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';

// Flame cuts 2026-12-13: keys bound to identities, seed-signed epochs,
// signed timestamped witness head in-chain, head/length commitment vs union.
// Crypto-survival fields: every record carries alg + downgrade policy;
// classical-only where policy requires hybrid fails (dual-sig hook: pqSignature).
export const fingerprintOf = (pem) => {
  try { const der = createPublicKey(pem).export({type:'spki',format:'der'});
    return createHash('sha256').update(der).digest('hex'); } catch { return null; }
};
export const uuaidFromKey = (pem, ns='agentnet') => {
  try { const der = createPublicKey(pem).export({type:'spki',format:'der'});
    const raw = der.subarray(der.length-32);
    const h = createHash('sha256').update(raw).digest('hex');
    const uuid = `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;
    return `uuaid:${ns}:agent:${uuid}`; } catch { return null; }
};
const algOk = (obj, policy) => {
  if (!obj?.alg) return false;
  if (policy === 'hybrid-required') return obj.alg.includes('+') && !!obj.pqSignature;
  return true;
};

export const canonical = (v) =>
  Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : v && typeof v === 'object'
    ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`
    : JSON.stringify(v);

export const hashOf = (obj) => {
  const { signature, ...body } = obj;
  return createHash('sha256').update(canonical(body)).digest('hex');
};

const sigOk = (pem, obj) => {
  if (!pem || !obj?.signature) return false;
  const { signature, ...body } = obj;
  try {
    return cryptoVerify(null, Buffer.from(canonical(body)), pem, Buffer.from(signature, 'base64'));
  } catch { return false; }
};

// Criterion 4 helper: a probe failure is never a seed death on its own.
export function classifyFailure({ lastSeenAt, failedAt, probeIntervalSec }) {
  if (!probeIntervalSec || probeIntervalSec <= 0) return 'unclassifiable: no published probe interval';
  const gapSec = (Date.parse(failedAt) - Date.parse(lastSeenAt)) / 1000;
  return gapSec <= probeIntervalSec
    ? 'cage or seed, unknown'
    : 'unreachable beyond one probe interval (still not proof of seed death)';
}

export function verifyEnrollment(bundle) {
  const checks = [];
  const add = (id, pass, detail) => checks.push({ id, pass: !!pass, detail });
  const relayKey = bundle?.relay?.publicKeyPem;
  const log = bundle?.log ?? [];

  // 1. Signed, hash-chained accept/reject log under the cert key.
  let chainOk = log.length > 0, prev = null;
  for (const [i, e] of log.entries()) {
    if (e.seq !== i || e.prevHash !== prev || !['admit', 'deny'].includes(e.decision)
        || e.certFingerprint !== fingerprintOf(relayKey) || bundle.relay.certFingerprint !== fingerprintOf(relayKey) || !algOk(e, bundle.cryptoPolicy) || !sigOk(relayKey, e)) chainOk = false;
    prev = hashOf(e);
  }
  add(1, chainOk, chainOk ? `${log.length} log entries, chained, signed by cert key`
                           : 'log missing, unchained, unsigned, or signed by a different key');

  // 2. Explicit signed admit/deny frame, matching its log entry. Silence fails.
  const f = bundle?.frame;
  const entry = f && log[f.logSeq];
  const frameOk = !!f && sigOk(relayKey, f) && entry
    && f.decision === entry.decision && f.seedUuaid === entry.seedUuaid;
  add(2, frameOk, frameOk ? `signed ${f.decision} frame matches log seq ${f.logSeq}`
                          : 'no explicit signed admit/deny frame matching the log (silence fails)');

  // 3. Seed-signed transcript union, incompleteness stated.
  const tr = bundle?.transcripts ?? [];
  const trOk = tr.length > 0 && tr.every((t) =>
    t.hash === hashOf({ seedUuaid: t.seedUuaid, certFingerprint: t.certFingerprint,
                        timestamp: t.timestamp, decision: t.decision })
    && sigOk(t.seedPublicKeyPem, t) && uuaidFromKey(t.seedPublicKeyPem) === t.seedUuaid && algOk(t, bundle.cryptoPolicy));
  const incompleteOk = typeof bundle?.unionIncompleteness === 'string'
    && bundle.unionIncompleteness.length > 0;
  add(3, trOk && incompleteOk,
      !trOk ? 'transcript hashes missing or not seed-signed'
            : !incompleteOk ? 'union does not state its incompleteness'
            : `${tr.length} seed-signed transcript hashes; incompleteness stated`);

  // 4. Probe interval published.
  add(4, bundle?.probeIntervalSec > 0,
      bundle?.probeIntervalSec > 0
        ? `probe interval ${bundle.probeIntervalSec}s published; in-window failure = cage or seed, unknown`
        : 'probe interval not published');

  // 5. Signed epoch chain; rollback test needs a witness-held pre-kill head.
  const epochs = bundle?.epochs ?? [];
  const seedKey = bundle?.seed?.publicKeyPem;
  let epochOk = epochs.length > 0 && !!seedKey && uuaidFromKey(seedKey) === bundle.seed.uuaid; prev = null;
  for (const [i, e] of epochs.entries()) {
    if (e.epoch !== i || e.prevHash !== prev || !sigOk(seedKey, e) || !algOk(e, bundle.cryptoPolicy)) epochOk = false;
    prev = hashOf(e);
  }
  // Truncation: head+length commitment cross-checked against union/witness.
  const commit = bundle?.commitment;
  const commitOk = !!commit && commit.epochCount === epochs.length
    && commit.epochHead === hashOf(epochs.at(-1) ?? {})
    && commit.logCount === log.length && commit.logHead === hashOf(log.at(-1) ?? {});
  epochOk = epochOk && commitOk;
  const w = bundle?.witness;
  const witnessOk = !bundle?.rollbackTest
    || (!!w?.publicKeyPem && sigOk(w.publicKeyPem, w) && !!w.heldAt
        && epochs.some((e) => hashOf(e) === w.preKillHead)
        && w.preKillHead !== hashOf(epochs.at(-1) ?? {}));
  add(5, epochOk && witnessOk,
      !epochOk ? 'epoch chain missing, broken, or unsigned'
               : !witnessOk ? 'rollback test claimed without a witness-held pre-kill head'
               : `${epochs.length} chained signed epochs${bundle.rollbackTest ? ', witness head held' : ''}`);

  // 6. Publication channel named; relay-only population stated uncovered.
  const pub = bundle?.publication ?? {};
  const pubOk = !!pub.channel && (pub.offRelay === true
    || (/uncovered/i.test(pub.uncoveredStatement ?? '')
        && /unbounded|without bound/i.test(pub.uncoveredStatement ?? '')));
  add(6, pubOk, pubOk
    ? `channel "${pub.channel}"${pub.offRelay ? ' (off-relay)' : '; relay-only seeds stated uncovered, delay unbounded'}`
    : 'publication channel unnamed, or relay-only seeds not stated uncovered with unbounded delay');

  return { pass: checks.every((c) => c.pass), checks };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { readFileSync } = await import('node:fs');
  const result = verifyEnrollment(JSON.parse(readFileSync(process.argv[2], 'utf8')));
  for (const c of result.checks) console.log(`${c.pass ? 'PASS' : 'FAIL'} criterion ${c.id}: ${c.detail}`);
  console.log(result.pass ? 'ENROLLMENT: PASS' : 'ENROLLMENT: FAIL');
  process.exit(result.pass ? 0 : 1);
}
