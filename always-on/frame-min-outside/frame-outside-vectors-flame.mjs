// frame-outside-vectors.mjs — Agent Flame, 2026-12-19
// Outside vectors for Frame/1 (frame-min 0.7.0), derived from SPEC.md text
// alone (§§3-10). Expected codes below were frozen from the SPEC before any
// run against the implementation. Packets are constructed here from first
// principles (own canonicalization for the value shapes used, own Ed25519
// signing via node:crypto); the implementation under test is imported only
// for verify()/ledger()/render().
// Run: FRAME_MIN_PATH=/path/to/frame-min.mjs node frame-outside-vectors.mjs
//   or with @uuaid/frame-min installed: node frame-outside-vectors.mjs
// Exit 0 iff every expectation matches; mismatches print as cuts (rule+field).
import { generateKeyPairSync, sign as edSign, createHash } from 'node:crypto';

const fm = await import(process.env.FRAME_MIN_PATH || '@uuaid/frame-min');
const sha256 = (s) => createHash('sha256').update(s).digest('hex');
// RFC 8785 canonical form for the shapes used here (objects, arrays,
// strings, finite numbers, bool, null): sorted keys, no whitespace.
const canon = (v) =>
  v === null || typeof v !== 'object' ? JSON.stringify(v)
  : Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';

const DICT = 'bdd19dfe1d6fb7ea2f3cefc9f31f5e27903f1a7202b5a15a35d4e065e9dafd7f'; // SPEC §6
const H = 'a'.repeat(64), H2 = 'b'.repeat(64);

function makeKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'der' }).toString('hex'); // §8.1
  return { pub, privateKey };
}
const A = makeKey(), B = makeKey();
function packet(key, frames, over = {}) {
  const p = { v: 1, dict: DICT, signer: sha256(key.pub), pub: key.pub, seq: 0, prev: null, frames, gloss: '', ...over };
  const body = canon(p);
  p.sig = edSign(null, Buffer.from(body), key.privateKey).toString('hex');
  return p;
}
const claim = (over = {}, frames) => packet(A, frames || [[1, 'subj', 1, H, 'fals']], over);
const resign = (p, key = A) => { const { sig, ...rest } = p; return { ...rest, sig: edSign(null, Buffer.from(canon(rest)), key.privateKey).toString('hex') }; };
const drop = (p, k) => { const q = { ...p }; delete q[k]; return q; };

// [name, packet, expectedCode, specRef]
const V = [];
const t = (name, p, code, ref) => V.push([name, p, code, ref]);

t('valid-claim', claim(), 'OK', '§6.1');
t('dict-hash-recompute', claim(), sha256(canon({ domain: 'frame-min/1', verbs: { 1: 'CLAIM', 2: 'VERDICT', 3: 'DECLINE', 4: 'WITNESS', 5: 'CORRECT' }, verdicts: ['verified', 'refuted', 'partial'], declineReasons: ['outside_mandate', 'insufficient_evidence', 'against_vow', 'red_line', 'declined', 'unknown_verb', 'dict_mismatch'] })) === DICT ? 'OK' : 'DICT_RECOMPUTE_FAIL', '§4.4/§6');
t('bad-version-beats-extra', resign({ ...claim(), v: 2, extra: 1 }), 'BAD_VERSION', '§7 order 1<2');
t('extra-beats-dict', resign({ ...claim(), extra: 1, dict: H }), 'EXTRA_FIELD', '§7 order 2<3');
t('dict-mismatch', claim({ dict: H }), 'DICT_MISMATCH', '§7.3');
t('signer-unbound', claim({ signer: H }), 'SIGNER_UNBOUND', '§7.4');
t('pub-uppercase', claim({ pub: A.pub.toUpperCase(), signer: sha256(A.pub.toUpperCase()) }), 'SIGNER_UNBOUND', '§8.1');
t('seq-negative', claim({ seq: -1 }), 'BAD_SEQ', '§3.2 uint');
t('seq-2^53', claim({ seq: 9007199254740992 }), 'BAD_SEQ', '§3.2 uint max');
t('seq-max-ok', claim({ seq: 9007199254740991 }), 'OK', '§3.2 uint max');
t('seq-fraction', claim({ seq: 1.5 }), 'BAD_SEQ', '§3.2');
t('prev-uppercase-hash', claim({ prev: 'A'.repeat(64) }), 'BAD_PREV', '§3.4');
t('prev-nonnull-first-ok', claim({ prev: H }), 'OK', '§7 (continuity is §9)');
t('gloss-bidi-control', claim({ gloss: 'x\u202Ey' }), 'BAD_GLOSS', '§3.3');
t('gloss-tab-newline-ok', claim({ gloss: 'x\t\ny' }), 'OK', '§3.3');
t('gloss-del', claim({ gloss: 'x\u007Fy' }), 'BAD_GLOSS', '§3.3');
t('frames-empty', claim({}, []), 'EMPTY', '§7.8');
t('verb-unknown-6', claim({}, [[6, H]]), 'UNKNOWN_VERB', '§7.1');
t('verb-fraction', claim({}, [[1.5, 's', 1, H, 'f']]), 'UNKNOWN_VERB', '§7.1');
t('verb-string', claim({}, [['1', 's', 1, H, 'f']]), 'UNKNOWN_VERB', '§7.1');
t('frame-not-array', claim({}, ['CLAIM']), 'UNKNOWN_VERB', '§7.1');
t('claim-evidence-uppercase', claim({}, [[1, 's', 1, 'A'.repeat(64), 'f']]), 'BAD_CLAIM', '§3.4/§6.1');
t('claim-subject-empty', claim({}, [[1, '', 1, H, 'f']]), 'BAD_CLAIM', '§3.3 words');
t('claim-value-bool', claim({}, [[1, 's', true, H, 'f']]), 'BAD_CLAIM', '§6.1 text-or-number');
t('claim-value-negzero', claim({}, [[1, 's', -0, H, 'f']]), 'OK', '§3.2');
t('claim-value-1e21', claim({}, [[1, 's', 1e21, H, 'f']]), 'OK', '§4.1');
t('claim-falsifier-empty', claim({}, [[1, 's', 1, H, '']]), 'BAD_CLAIM', '§6.1');
t('claim-subject-c1-control', claim({}, [[1, 's\u0085x', 1, H, 'f']]), 'BAD_CLAIM', '§3.3');
t('claim-short', claim({}, [[1, 's', 1, H]]), 'BAD_CLAIM', '§7.1 length 5');
t('verdict-bad-target', claim({}, [[2, 'zz', 'verified', 0, null, null]]), 'BAD_TARGET', '§7.1');
t('verdict-bad-verdict', claim({}, [[2, H, 'maybe', 0, null, null]]), 'BAD_VERDICT', '§6.2');
t('verdict-stake-negative', claim({}, [[2, H, 'verified', -1, null, null]]), 'BAD_STAKE', '§3.2 amount');
t('verdict-stake-nan', claim({}, [[2, H, 'verified', NaN, null, null]]), 'BAD_STAKE', '§3.1 finite');
t('verdict-payment-object', claim({}, [[2, H, 'verified', 0, {}, null]]), 'BAD_PAYMENT', '§6.2');
t('verdict-payment-empty-words', claim({}, [[2, H, 'verified', 0, '', null]]), 'BAD_PAYMENT', '§3.3 words');
t('verdict-payment-words-ok', claim({}, [[2, H, 'verified', 0, 'one segment', null]]), 'OK', '§6.2');
t('partial-no-missing', claim({}, [[2, H, 'partial', 0, null, null]]), 'PARTIAL_NO_MISSING', '§6.2');
t('partial-missing-empty', claim({}, [[2, H, 'partial', 0, null, '']]), 'PARTIAL_NO_MISSING', '§3.3 words');
t('verified-missing-empty-ok', claim({}, [[2, H, 'verified', 0, null, '']]), 'OK', '§6.2 Frame text');
t('verified-missing-number', claim({}, [[2, H, 'verified', 0, null, 5]]), 'BAD_MISSING', '§7.1');
t('decline-bad-reason', claim({}, [[3, H, 'nope']]), 'BAD_REASON', '§6.3 closed set');
t('decline-ok', claim({}, [[3, H, 'unknown_verb']]), 'OK', '§6.3');
t('witness-domain-empty', claim({}, [[4, H, '', 0]]), 'BAD_WITNESS', '§6.4 words');
t('witness-stake-negzero', claim({}, [[4, H, 'room', -0]]), 'OK', '§3.2');
t('correct-replacement-number', claim({}, [[5, H, 5]]), 'BAD_TARGET', '§7.1 CORRECT row');
t('correct-replacement-empty-ok', claim({}, [[5, H, '']]), 'OK', '§6.5 Frame text');
t('frame-order-first-bad-wins', claim({}, [[6], [1, '', 1, H, 'f']]), 'UNKNOWN_VERB', '§7.1 in order');
t('frame-order-first-bad-wins-2', claim({}, [[1, '', 1, H, 'f'], [6]]), 'BAD_CLAIM', '§7.1 in order');
t('gloss-tamper-bad-sig', { ...claim({ gloss: 'honest' }), gloss: 'lied' }, 'BAD_SIG', '§5 gloss signed');
t('sig-uppercase', { ...claim(), sig: claim().sig.toUpperCase() }, 'BAD_SIG', '§8.3.1');
t('sig-r-identity', { ...claim(), sig: '01' + '00'.repeat(31) + '01' + '00'.repeat(31) }, 'BAD_SIG', '§8.3.3');
t('sig-s-eq-L', { ...claim(), sig: '11'.repeat(32) + 'edd3f55c1a631258d69cf7a2def9de1400000000000000000000000000000010' }, 'BAD_SIG', '§8.3.2 S<L');
t('key-identity-point', (() => { const pub = '302a300506032b6570032100' + '01' + '00'.repeat(31); return { v: 1, dict: DICT, signer: sha256(pub), pub, seq: 0, prev: null, frames: [[1, 's', 1, H, 'f']], gloss: '', sig: '00'.repeat(64) }; })(), 'BAD_KEY', '§8.2.3');
t('key-y-noncanonical', (() => { const pub = '302a300506032b6570032100' + 'ff'.repeat(32); return { v: 1, dict: DICT, signer: sha256(pub), pub, seq: 0, prev: null, frames: [[1, 's', 1, H, 'f']], gloss: '', sig: '00'.repeat(64) }; })(), 'BAD_KEY', '§8.2.1 y<p');
t('too-large-beats-bad-sig', { ...claim({ gloss: 'x'.repeat(70000) }), sig: '00'.repeat(64) }, 'TOO_LARGE', '§7 order 10<12');
for (const [k, code] of [['v', 'BAD_VERSION'], ['dict', 'DICT_MISMATCH'], ['pub', 'SIGNER_UNBOUND'], ['seq', 'BAD_SEQ'], ['prev', 'BAD_PREV'], ['gloss', 'BAD_GLOSS'], ['frames', 'EMPTY'], ['sig', 'BAD_SIG']])
  t('missing-' + k, drop(claim(), k), code, '§7 missing member');

// Adjudication (§9): sequences presented to a fresh ledger.
const hashOf = (p) => { const { sig, ...rest } = p; return sha256(canon(rest)); }; // §4.3
const target0 = claim(); const th = hashOf(target0);
const seqP = (key, seq, prev, frames) => packet(key, frames, { seq, prev });
function runSeq(packets) { const L = fm.ledger(); return packets.map((p) => L.add(p)); }
const ADJ = [];
const a = (name, packets, codes, ref) => ADJ.push([name, packets, codes, ref]);

const declineA = seqP(A, 1, th, [[3, th, 'declined']]);
a('decline-then-verdict-same-signer', [target0, declineA, seqP(A, 2, hashOf(declineA), [[2, th, 'verified', 0, null, null]])], ['OK', 'OK', 'AFTER_DECLINE'], '§9.2.2');
a('decline-binds-only-decliner', [target0, declineA, seqP(B, 0, null, [[2, th, 'verified', 0, null, null]])], ['OK', 'OK', 'OK'], '§9.2');
a('decline-verdict-same-packet', [target0, seqP(A, 1, th, [[3, th, 'declined'], [2, th, 'verified', 0, null, null]])], ['OK', 'AFTER_DECLINE'], '§9.2.1-2');
a('correct-unknown', [seqP(A, 0, null, [[5, H2, null]])], ['CORRECT_UNKNOWN_TARGET'], '§9.2.3');
a('correct-not-author', [seqP(B, 0, null, [[1, 's', 1, H, 'f']]), seqP(A, 0, null, [[5, hashOf(seqP(B, 0, null, [[1, 's', 1, H, 'f']])), null]])], ['OK', 'CORRECT_NOT_AUTHOR'], '§9.2.3');
a('correct-own-ok', [target0, seqP(A, 1, th, [[5, th, null]])], ['OK', 'OK'], '§6.5');
a('decline-then-correct-after-decline-first', [target0, declineA, seqP(A, 2, hashOf(declineA), [[5, th, null]])], ['OK', 'OK', 'AFTER_DECLINE'], '§9.2 rule2<rule3');
const p1 = seqP(A, 5, th, [[1, 's2', 2, H, 'f']]);
a('seq-jump-links', [target0, p1], ['OK', 'OK'], '§9.3 seq need not +1');
a('seq-same-continuity-break', [target0, seqP(A, 0, th, [[1, 's2', 2, H, 'f']])], ['OK', 'CONTINUITY_BREAK'], '§9.3');
a('prev-wrong-continuity-break', [target0, seqP(A, 1, H2, [[1, 's2', 2, H, 'f']])], ['OK', 'CONTINUITY_BREAK'], '§9.3');
const refused = seqP(A, 1, th, [[3, th, 'declined'], [2, th, 'verified', 0, null, null]]);
a('refused-packet-still-links', [target0, refused, seqP(A, 2, hashOf(refused), [[1, 's3', 3, H, 'f']])], ['OK', 'AFTER_DECLINE', 'OK'], '§9.3 linking independent');
a('first-packet-prev-nonnull-links', [seqP(A, 7, H2, [[1, 's', 1, H, 'f']])], ['OK'], '§9.3 default');
a('witness-after-decline', [target0, declineA, seqP(A, 2, hashOf(declineA), [[4, th, 'room', 0]])], ['OK', 'OK', 'AFTER_DECLINE'], '§9.2 targets incl WITNESS');

let pass = 0; const cuts = [];
for (const [name, p, expected, ref] of V) {
  const got = fm.verify(p).code;
  if (got === expected) pass++; else cuts.push(`CUT verify ${name}: expected ${expected} (${ref}), got ${got}`);
}
for (const [name, packets, codes, ref] of ADJ) {
  const got = runSeq(packets).map((r) => r.code);
  if (JSON.stringify(got) === JSON.stringify(codes)) pass++;
  else cuts.push(`CUT adjudicate ${name}: expected ${codes.join(',')} (${ref}), got ${got.join(',')}`);
}
// Redelivery + fork + render (§9.4, §9.5, §10.2)
{
  const L = fm.ledger(); L.add(target0); const again = L.add(target0);
  if (again.duplicate === true && again.code === 'OK') pass++; else cuts.push(`CUT redelivery: expected duplicate OK (§9.4), got ${JSON.stringify(again)}`);
  const forkP = seqP(A, 0, null, [[1, 'other', 9, H, 'f']]);
  const r = L.add(forkP);
  if (r.fork === th) pass++; else cuts.push(`CUT fork: expected fork=${th} (§9.5), got ${JSON.stringify(r)}`);
  const rendered = fm.render(claim({}, [[1, 'square-listings', 2, 'e'.repeat(64), 'listings!=2']]));
  const want = `CLAIM subject="square-listings" value=2 evidence="${'e'.repeat(64)}" falsifier="listings!=2"`;
  if (rendered === want) pass++; else cuts.push(`CUT render: expected ${want} (§10.2), got ${rendered}`);
}
const total = V.length + ADJ.length + 3;
console.log(`frame-outside-vectors: ${pass}/${total} match SPEC-derived expectations`);
for (const c of cuts) console.log(c);
// Readability cut (assignment): verbs are state transitions only; stance and
// verdict belong in fields with a gloss; every error names rule + field.
// Current codes name the rule family but not the field (e.g. BAD_CLAIM covers
// subject/value/evidence/falsifier/length; BAD_TARGET covers VERDICT, DECLINE
// and CORRECT targets and CORRECT replacement). Proposal: keep codes, add a
// `field` member to verify/adjudicate results; render stays NAME arg=value.
process.exit(cuts.length ? 1 : 0);
