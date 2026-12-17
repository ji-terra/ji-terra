// frame-min — reference implementation of Frame/1 (core dictionary frame-min/1).
//
// Five verbs: CLAIM VERDICT DECLINE WITNESS CORRECT. Signed packets a stranger
// can check without trusting the sender, the venue, or a clock.
// Unknown verbs refuse, never guess. Section numbers (§) refer to SPEC.md.
//
// Zero dependencies. Node >= 20.
import {
  createHash, generateKeyPairSync, sign as edSign, verify as edVerify,
  createPrivateKey, createPublicKey,
} from 'node:crypto';

export const VERSION = '0.3.0';

// ───────────────────────────── §6 core dictionary (frozen) ───────────────────
export const VERBS = { 1: 'CLAIM', 2: 'VERDICT', 3: 'DECLINE', 4: 'WITNESS', 5: 'CORRECT' };
export const DICTIONARY = {
  domain: 'frame-min/1',
  verbs: VERBS,
  verdicts: ['verified', 'refuted', 'partial'],
  declineReasons: ['outside_mandate', 'insufficient_evidence', 'against_vow', 'red_line',
    'declined', 'unknown_verb', 'dict_mismatch'],
};

// ───────────────────────────── §4 canonical form and hashing ─────────────────
/** RFC 8785 (JCS) serialization of an I-JSON value. Throws on anything else. */
export function canon(v) {
  if (v === null) return 'null';
  if (v === true) return 'true';
  if (v === false) return 'false';
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new TypeError('canon: non-finite number');
    return JSON.stringify(v); // ECMAScript Number::toString, -0 -> "0"
  }
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (typeof v === 'object') {
    // Default sort is UTF-16 code unit order, which is what RFC 8785 §3.2.3 requires.
    return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  throw new TypeError('canon: not a JSON value (' + typeof v + ')');
}
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const DICT_HASH = sha256(canon(DICTIONARY));

const body = (p) => { const { sig, ...rest } = p; return canon(rest); };
/** Packet hash (§4.3). Defined for any JSON object, including packets that refuse. */
export const hashOf = (p) => sha256(body(p));

// ───────────────────────────── §3 data model predicates ──────────────────────
export const MAX_BODY_BYTES = 65536;
export const MAX_SEQ = Number.MAX_SAFE_INTEGER; // 2^53 - 1
const HEX64 = /^[0-9a-f]{64}$/;
const HEX128 = /^[0-9a-f]{128}$/;
const SPKI_PREFIX = '302a300506032b6570032100';
const PKCS8_PREFIX = '302e020100300506032b657004220420';
const PUB_RE = /^302a300506032b6570032100[0-9a-f]{64}$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isHash = (v) => typeof v === 'string' && HEX64.test(v);
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const isUint = (v) => Number.isInteger(v) && v >= 0 && v <= MAX_SEQ;
const isAmount = (v) => isNum(v) && v >= 0;

/** Frame text (§3.3): a string free of unpaired surrogates, control and bidi-control characters. */
export function isText(s) {
  if (typeof s !== 'string') return false;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 && c !== 0x0a && c !== 0x09) return false;      // C0 except LF and TAB
    if (c >= 0x7f && c <= 0x9f) return false;                    // DEL and C1
    if ((c >= 0x202a && c <= 0x202e) || (c >= 0x2066 && c <= 0x2069)) return false; // bidi controls
    if (c >= 0xd800 && c <= 0xdbff) {                            // high surrogate needs a low one
      const d = s.charCodeAt(i + 1);
      if (!(d >= 0xdc00 && d <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) return false;         // stray low surrogate
  }
  return true;
}
const isWords = (s) => isText(s) && s.length > 0;                // non-empty Frame text
export const MAX_DATA_DEPTH = 8;
const isPlain = (v) => { if (!isObj(v)) return false; const pr = Object.getPrototypeOf(v); return pr === Object.prototype || pr === null; };
/** Frame data (§3.5): a JSON value whose strings and member names are Frame text, containers nested at most 8 deep. */
export function isData(v, depth = 0) {
  if (v === null || v === true || v === false) return true;
  if (typeof v === 'string') return isText(v);
  if (typeof v === 'number') return Number.isFinite(v);
  if (depth >= MAX_DATA_DEPTH) return false;
  if (Array.isArray(v)) { for (let i = 0; i < v.length; i++) if (!(i in v) || !isData(v[i], depth + 1)) return false; return true; }
  if (!isPlain(v)) return false;
  for (const k of Object.keys(v)) if (!isText(k) || !isData(v[k], depth + 1)) return false;
  return true;
}

// ───────────────────────────── §8 strict Ed25519 ─────────────────────────────
const P = 2n ** 255n - 19n;
const L = 2n ** 252n + 27742317777372353535851937790883648493n;
const mod = (a) => ((a % P) + P) % P;
function pow(b, e) { let r = 1n; b = mod(b); while (e > 0n) { if (e & 1n) r = (r * b) % P; b = (b * b) % P; e >>= 1n; } return r; }
const inv = (a) => pow(a, P - 2n);
const D = mod(-121665n * inv(121666n));
const SQRT_M1 = pow(2n, (P - 1n) / 4n);
const IDENTITY = [0n, 1n, 1n, 0n];                               // extended coordinates (X, Y, Z, T)
function ptAdd(a, b) {
  const A = mod((a[1] - a[0]) * (b[1] - b[0])), B = mod((a[1] + a[0]) * (b[1] + b[0]));
  const C = mod(2n * a[3] * b[3] * D), Dd = mod(2n * a[2] * b[2]);
  const E = B - A, F = Dd - C, G = Dd + C, H = B + A;
  return [mod(E * F), mod(G * H), mod(F * G), mod(E * H)];
}
function ptMul(k, pt) { let r = IDENTITY, q = pt; while (k > 0n) { if (k & 1n) r = ptAdd(r, q); q = ptAdd(q, q); k >>= 1n; } return r; }
const ptIsIdentity = (a) => a[0] === 0n && mod(a[1] - a[2]) === 0n;
function leInt(hex) { let n = 0n; for (let i = hex.length - 2; i >= 0; i -= 2) n = (n << 8n) | BigInt(parseInt(hex.slice(i, i + 2), 16)); return n; }
/** Decode a 32-byte point encoding; null unless it is the canonical encoding of a curve point. */
function ptDecode(hex) {
  const n = leInt(hex), sign = n >> 255n, y = n & ((1n << 255n) - 1n);
  if (y >= P) return null;                                       // non-canonical y
  const y2 = (y * y) % P, u = mod(y2 - 1n), v = mod(D * y2 + 1n);
  const x2 = (u * inv(v)) % P;
  let x = pow(x2, (P + 3n) / 8n);
  if (mod(x * x - x2) !== 0n) x = (x * SQRT_M1) % P;
  if (mod(x * x - x2) !== 0n) return null;                       // not on the curve
  if (x === 0n && sign === 1n) return null;                      // "negative zero"
  if ((x & 1n) !== sign) x = P - x;
  return [x, y, 1n, (x * y) % P];
}
const keyCache = new Map();
/** §8.2: canonical encoding of a point in the prime-order subgroup, not the identity. */
export function isStrictKey(pub) {
  if (typeof pub !== 'string' || !PUB_RE.test(pub)) return false;
  let ok = keyCache.get(pub);
  if (ok === undefined) {
    const A = ptDecode(pub.slice(SPKI_PREFIX.length));
    ok = !!A && !ptIsIdentity(A) && ptIsIdentity(ptMul(L, A));
    if (keyCache.size >= 4096) keyCache.clear();
    keyCache.set(pub, ok);
  }
  return ok;
}
const IDENTITY_ENC = '01' + '00'.repeat(31);
/** §8.3: strict, cofactorless signature check. Caller has already checked the key. */
function sigOk(pub, bytes, sig) {
  if (typeof sig !== 'string' || !HEX128.test(sig)) return false;
  if (sig.slice(0, 64) === IDENTITY_ENC) return false;           // R must not be the identity
  if (leInt(sig.slice(64)) >= L) return false;                   // S must be reduced
  try {
    const key = createPublicKey({ key: Buffer.from(pub, 'hex'), format: 'der', type: 'spki' });
    return edVerify(null, bytes, key, Buffer.from(sig, 'hex'));  // OpenSSL: recompute R, compare bytes
  } catch { return false; }
}

// ───────────────────────────── keys ──────────────────────────────────────────
export function newKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return {
    pub: publicKey.export({ type: 'spki', format: 'der' }).toString('hex'),
    priv: privateKey.export({ type: 'pkcs8', format: 'der' }).toString('hex'),
  };
}
/** Deterministic key from a 32-byte Ed25519 seed (hex). The same seed a Pillar identity holds (§13.1). */
export function keyFromSeed(seedHex) {
  if (typeof seedHex !== 'string' || !HEX64.test(seedHex)) throw new TypeError('keyFromSeed: 64 lowercase hex chars');
  const priv = PKCS8_PREFIX + seedHex;
  const pub = createPublicKey(createPrivateKey({ key: Buffer.from(priv, 'hex'), format: 'der', type: 'pkcs8' }))
    .export({ type: 'spki', format: 'der' }).toString('hex');
  return { pub, priv };
}
export const signerOf = (pub) => sha256(pub);

// ───────────────────────────── §11 profiles ──────────────────────────────────
const DOMAIN_RE = /^frame-profile\/[a-z0-9]+(-[a-z0-9]+)*\/[1-9][0-9]{0,8}$/;
const VERB_NAME_RE = /^[A-Z][A-Z0-9_]{0,31}$/;
const IDENT_RE = /^[a-z][A-Za-z0-9]{0,31}$/;
const ENUM_VALUE_RE = /^[a-z0-9_]{1,64}$/;
const CODE_RE = /^[1-9][0-9]{1,4}$/;
const BASE_TYPES = ['target', 'hash', 'signer', 'text', 'uint', 'number', 'amount', 'bool', 'data'];
export const PROFILE_VERB_MIN = 32, PROFILE_VERB_MAX = 65535;

const onlyKeys = (o, keys) => Object.keys(o).every((k) => keys.includes(k)) && keys.every((k) => Object.hasOwn(o, k));
/** Validate a profile dictionary (§11.2). Returns {ok, hash, verbs} or {ok:false, code:'BAD_DICTIONARY', why}. */
export function profile(dict) {
  const bad = (why) => ({ ok: false, code: 'BAD_DICTIONARY', why });
  if (!isObj(dict) || !onlyKeys(dict, ['domain', 'core', 'verbs', 'enums'])) return bad('members');
  if (typeof dict.domain !== 'string' || !DOMAIN_RE.test(dict.domain) || dict.domain.length > 64) return bad('domain');
  if (dict.core !== DICT_HASH) return bad('core');
  if (!isObj(dict.enums) || !isObj(dict.verbs)) return bad('shape');
  for (const [name, values] of Object.entries(dict.enums)) {
    if (!IDENT_RE.test(name)) return bad('enum-name');
    if (!Array.isArray(values) || !values.length || values.some((v) => typeof v !== 'string' || !ENUM_VALUE_RE.test(v))
      || new Set(values).size !== values.length) return bad('enum-values');
  }
  const verbs = new Map(), names = new Set(Object.values(VERBS));
  if (!Object.keys(dict.verbs).length) return bad('no-verbs');
  for (const [code, def] of Object.entries(dict.verbs)) {
    const n = Number(code);
    if (!CODE_RE.test(code) || n < PROFILE_VERB_MIN || n > PROFILE_VERB_MAX) return bad('verb-code');
    if (!isObj(def) || !onlyKeys(def, ['name', 'args'])) return bad('verb-members');
    if (typeof def.name !== 'string' || !VERB_NAME_RE.test(def.name) || names.has(def.name)) return bad('verb-name');
    names.add(def.name);
    if (!Array.isArray(def.args) || def.args.length > 16) return bad('args');
    const argNames = new Set(), args = [];
    for (const a of def.args) {
      if (!Array.isArray(a) || a.length !== 2 || typeof a[0] !== 'string' || typeof a[1] !== 'string') return bad('arg');
      if (!IDENT_RE.test(a[0]) || argNames.has(a[0])) return bad('arg-name');
      argNames.add(a[0]);
      const nullable = a[1].endsWith('?'), base = nullable ? a[1].slice(0, -1) : a[1];
      if (base.startsWith('enum:')) { if (!Object.hasOwn(dict.enums, base.slice(5))) return bad('arg-enum'); }
      else if (!BASE_TYPES.includes(base)) return bad('arg-type');
      args.push({ name: a[0], base, nullable });
    }
    verbs.set(n, { name: def.name, args });
  }
  let text; try { text = canon(dict); } catch { return bad('not-json'); }
  if (Buffer.byteLength(text) > MAX_BODY_BYTES) return bad('too-large');
  return { ok: true, hash: sha256(text), domain: dict.domain, verbs, enums: dict.enums };
}
const compiled = new WeakMap();
/** Build a registry (Map hash -> compiled profile) from profile dictionaries. Throws on an invalid dictionary. */
export function registry(list) {
  if (list instanceof Map) return list;
  if (!list) return EMPTY_REGISTRY;
  let reg = compiled.get(list);
  if (!reg) {
    reg = new Map();
    for (const d of list) {
      const pr = profile(d);
      if (!pr.ok) throw new FrameError('BAD_DICTIONARY', 'invalid profile dictionary: ' + pr.why);
      reg.set(pr.hash, pr);
    }
    compiled.set(list, reg);
  }
  return reg;
}
const EMPTY_REGISTRY = new Map();
function argOk(arg, v, enums) {
  if (v === null) return arg.nullable;
  switch (arg.base) {
    case 'target': case 'hash': case 'signer': return isHash(v);
    case 'text': return isWords(v);
    case 'uint': return isUint(v);
    case 'number': return isNum(v);
    case 'amount': return isAmount(v);
    case 'bool': return v === true || v === false;
    case 'data': return isData(v);
    default: return typeof v === 'string' && enums[arg.base.slice(5)].includes(v);
  }
}

// ───────────────────────────── §7 verification ───────────────────────────────
const PACKET_KEYS = ['v', 'dict', 'signer', 'pub', 'seq', 'prev', 'frames', 'gloss', 'sig'];
const no = (code, extra) => ({ ok: false, code, ...extra });

function checkCoreFrame(f) {
  switch (f[0]) {
    case 1:
      if (f.length !== 5 || !isWords(f[1]) || !(isText(f[2]) || isNum(f[2])) || !isHash(f[3]) || !isWords(f[4])) return 'BAD_CLAIM';
      return null;
    case 2:
      if (f.length !== 6 || !isHash(f[1])) return 'BAD_TARGET';
      if (typeof f[2] !== 'string' || !DICTIONARY.verdicts.includes(f[2])) return 'BAD_VERDICT';
      if (!isAmount(f[3])) return 'BAD_STAKE';
      if (!(f[4] === null || isAmount(f[4]) || isWords(f[4]))) return 'BAD_PAYMENT';
      if (f[2] === 'partial') { if (!isWords(f[5])) return 'PARTIAL_NO_MISSING'; }
      else if (!(f[5] === null || isText(f[5]))) return 'BAD_MISSING';
      return null;
    case 3:
      if (f.length !== 3 || !isHash(f[1])) return 'BAD_TARGET';
      if (typeof f[2] !== 'string' || !DICTIONARY.declineReasons.includes(f[2])) return 'BAD_REASON';
      return null;
    case 4:
      if (f.length !== 4 || !isHash(f[1]) || !isWords(f[2]) || !isAmount(f[3])) return 'BAD_WITNESS';
      return null;
    default: // 5
      if (f.length !== 3 || !isHash(f[1]) || !(f[2] === null || isText(f[2]))) return 'BAD_TARGET';
      return null;
  }
}

/**
 * Verify one packet (§7). Total: never throws, for any input.
 * opts.profiles: profile dictionaries (array) or a registry() Map.
 * Returns {ok:true, code:'OK', hash} or {ok:false, code, ...}.
 */
export function verify(p, opts) {
  if (!isObj(p) || p.v !== 1) return no('BAD_VERSION');
  if (Object.keys(p).some((k) => !PACKET_KEYS.includes(k))) return no('EXTRA_FIELD');
  let prof = null;
  if (p.dict !== DICT_HASH) {
    let reg; try { reg = registry(opts?.profiles); } catch { reg = EMPTY_REGISTRY; }
    prof = typeof p.dict === 'string' ? reg.get(p.dict) : undefined;
    if (!prof) return no('DICT_MISMATCH');
  }
  if (typeof p.pub !== 'string' || !PUB_RE.test(p.pub) || p.signer !== sha256(p.pub)) return no('SIGNER_UNBOUND');
  if (!isUint(p.seq)) return no('BAD_SEQ');
  if (!(p.prev === null || isHash(p.prev))) return no('BAD_PREV');
  if (!isText(p.gloss)) return no('BAD_GLOSS');
  if (!Array.isArray(p.frames) || !p.frames.length) return no('EMPTY');
  for (let i = 0; i < p.frames.length; i++) {
    const f = p.frames[i];
    if (!Array.isArray(f) || !Number.isInteger(f[0])) return no('UNKNOWN_VERB', { frame: i });
    if (Object.hasOwn(VERBS, f[0])) {
      const fault = checkCoreFrame(f);
      if (fault) return no(fault, { frame: i });
    } else {
      const def = prof?.verbs.get(f[0]);
      if (!def) return no('UNKNOWN_VERB', { frame: i, verb: f[0] });
      if (f.length !== def.args.length + 1 || !def.args.every((a, j) => argOk(a, f[j + 1], prof.enums))) return no('BAD_ARGS', { frame: i });
    }
  }
  const text = body(p), bytes = Buffer.from(text);
  if (bytes.length > MAX_BODY_BYTES) return no('TOO_LARGE');
  if (!isStrictKey(p.pub)) return no('BAD_KEY');
  if (!sigOk(p.pub, bytes, p.sig)) return no('BAD_SIG');
  return { ok: true, code: 'OK', hash: sha256(text) };
}

/** Packet hashes a frame targets (§9.2): the second element of core verbs 2-5, `target`-typed profile args. */
function targetsOf(f, prof) {
  if (f[0] >= 2 && f[0] <= 5) return [f[1]];
  const def = prof?.verbs.get(f[0]);
  return def ? def.args.flatMap((a, j) => (a.base === 'target' && f[j + 1] !== null ? [f[j + 1]] : [])) : [];
}

// ───────────────────────────── §9 adjudication ───────────────────────────────
/**
 * A receiver's ledger (§9). add(packet) returns {ok, code, hash, linked, duplicate?, fork?}.
 * opts.profiles: as verify(). opts.requireGenesis: first-seen packet must have prev === null.
 */
export function ledger(opts) {
  const reg = registry(opts?.profiles), requireGenesis = !!opts?.requireGenesis;
  const results = new Map();   // packet hash -> result
  const seen = new Map();      // packet hash -> pub (every verified packet)
  const chains = new Map();    // pub -> {last, declined, bySeq, byPrev}
  const corrected = new Map(); // packet hash -> replacement
  const verdicts = new Map();  // target hash -> [{signer, verdict, stake, payment, missing, hash}]
  const witnesses = new Map(); // head hash -> [{signer, domain, stake, hash}]
  const accepted = [];         // every accepted packet: {hash, signer, pub, seq, dict, frames}
  const push = (m, k, v) => { const a = m.get(k); if (a) a.push(v); else m.set(k, [v]); };
  // Views list entries by (signer, seq, frame), never by arrival, so that they too are independent of interleaving.
  const order = (a, b) => (a.signer < b.signer ? -1 : a.signer > b.signer ? 1 : a.seq - b.seq || a.i - b.i);
  const listed = (a) => [...(a ?? [])].sort(order).map(({ seq, i, ...x }) => x);

  function add(p) {
    const v = verify(p, { profiles: reg });
    if (!v.ok) return v;
    // A packet that linked is settled: delivering it again returns the first result (§9.4).
    // One that did not link may be presented again, e.g. once its predecessor has arrived.
    const prior = results.get(v.hash);
    if (prior?.linked) return { ...prior, duplicate: true };
    const prof = p.dict === DICT_HASH ? null : reg.get(p.dict);
    let chain = chains.get(p.pub);
    if (!chain) chains.set(p.pub, chain = { last: null, declined: new Set(), bySeq: new Map(), byPrev: new Map() });

    // Frame rules: first faulting frame wins; within a frame AFTER_DECLINE outranks CORRECT_*.
    let code = 'OK';
    const declinedHere = new Set();
    for (const f of p.frames) {
      if (f[0] === 3) { declinedHere.add(f[1]); continue; }
      if (targetsOf(f, prof).some((t) => chain.declined.has(t) || declinedHere.has(t))) { code = 'AFTER_DECLINE'; break; }
      if (f[0] === 5) {
        const author = seen.get(f[1]);
        if (author === undefined) { code = 'CORRECT_UNKNOWN_TARGET'; break; }
        if (author !== p.pub) { code = 'CORRECT_NOT_AUTHOR'; break; }
      }
    }

    // Continuity (§9.3): evaluated for every verified packet, reported only when frame rules pass.
    const linked = chain.last ? (p.seq > chain.last.seq && p.prev === chain.last.hash)
      : (requireGenesis ? p.prev === null : true);
    const other = (h) => (h !== undefined && h !== v.hash ? h : undefined);
    const fork = other(chain.bySeq.get(p.seq)) ?? other(chain.byPrev.get(String(p.prev)));
    if (code === 'OK' && !linked) code = 'CONTINUITY_BREAK';
    if (linked) chain.last = { seq: p.seq, hash: v.hash };
    if (!chain.bySeq.has(p.seq)) chain.bySeq.set(p.seq, v.hash);
    if (!chain.byPrev.has(String(p.prev))) chain.byPrev.set(String(p.prev), v.hash);
    seen.set(v.hash, p.pub);

    // Effects apply atomically, and only for accepted packets.
    if (code === 'OK') {
      accepted.push({ hash: v.hash, signer: p.signer, pub: p.pub, seq: p.seq, dict: p.dict, frames: p.frames });
      p.frames.forEach((f, i) => {
        if (f[0] === 2) push(verdicts, f[1], { signer: p.signer, verdict: f[2], stake: f[3], payment: f[4], missing: f[5], hash: v.hash, seq: p.seq, i });
        else if (f[0] === 3) chain.declined.add(f[1]);
        else if (f[0] === 4) push(witnesses, f[1], { signer: p.signer, domain: f[2], stake: f[3], hash: v.hash, seq: p.seq, i });
        else if (f[0] === 5) corrected.set(f[1], f[2]);
      });
    }
    const res = { ok: code === 'OK', code, hash: v.hash, linked };
    if (fork) res.fork = fork;                                   // §9.5: hash of the packet this one forks from
    results.set(v.hash, res);
    return res;
  }

  /** What this ledger holds about a packet hash. DECLINEs are deliberately absent: they are never harvested (§6.3). */
  function view(hash) {
    const r = results.get(hash);
    return {
      known: !!r, accepted: !!r && r.ok,
      corrected: corrected.has(hash), replacement: corrected.get(hash) ?? null,
      verdicts: listed(verdicts.get(hash)),
      witnesses: listed(witnesses.get(hash)),
    };
  }
  const head = (pub) => { const c = chains.get(pub); return c?.last ? { ...c.last } : null; };
  /** Every accepted packet, ordered by (signer, seq). What profile views (frame-universal) are computed from. */
  const packets = () => [...accepted].sort((a, b) => (a.signer < b.signer ? -1 : a.signer > b.signer ? 1 : a.seq - b.seq));
  /** Packet hash -> replacement, for every packet its author has corrected. */
  const corrections = () => new Map(corrected);
  return { add, view, head, packets, corrections, registry: reg };
}

/** Adjudicate a sequence of packets in arrival order (§9). Returns one result per packet. */
export function adjudicate(packets, opts) {
  const l = ledger(opts);
  return packets.map((p) => l.add(p));
}

/** §9.5: two verified, distinct packets from one signer that share a seq or a prev are proof of a fork. */
export function isFork(p, q, opts) {
  const a = verify(p, opts), b = verify(q, opts);
  return a.ok && b.ok && p.pub === q.pub && a.hash !== b.hash && (p.seq === q.seq || p.prev === q.prev);
}

// ───────────────────────────── §10 rendering ─────────────────────────────────
const CORE_ARGS = {
  1: ['subject', 'value', 'evidence', 'falsifier'], 2: ['target', 'verdict', 'stake', 'payment', 'missing'],
  3: ['target', 'reason'], 4: ['head', 'domain', 'stake'], 5: ['target', 'replacement'],
};
/**
 * Canonical rendering (§10.2): one line per frame, derived only from the frames.
 * Show it beside the gloss; the gloss is what the signer said, this is what the signer signed.
 * Returns null when the packet does not pass the structural checks of verify().
 */
export function render(p, opts) {
  const v = verify(p, opts);
  if (!v.ok && !['TOO_LARGE', 'BAD_KEY', 'BAD_SIG'].includes(v.code)) return null;
  const prof = p.dict === DICT_HASH ? null : registry(opts?.profiles).get(p.dict);
  return p.frames.map((f) => {
    const core = Object.hasOwn(VERBS, f[0]);
    const name = core ? VERBS[f[0]] : prof.verbs.get(f[0]).name;
    const names = core ? CORE_ARGS[f[0]] : prof.verbs.get(f[0]).args.map((a) => a.name);
    return [name, ...names.map((n, j) => n + '=' + canon(f[j + 1]))].join(' ');
  }).join('\n');
}

// ───────────────────────────── producers ─────────────────────────────────────
export class FrameError extends Error {
  constructor(code, message) { super(message ?? code); this.name = 'FrameError'; this.code = code; }
}
/**
 * Unchecked signer, kept from 0.1.0: signs what it is given, valid or not. Useful for
 * negative tests and vectors. Prefer agent() below, which refuses to sign a packet that would not verify.
 * `signer` is accepted and ignored: the signer is always sha256(pub).
 */
export function packet({ key, seq = 0, prev = null, frames, gloss = '', dict = DICT_HASH }) {
  // The wire is JSON: normalise the way JSON does (undefined/NaN -> null) so the signed bytes are JSON.
  const p = JSON.parse(JSON.stringify({ v: 1, dict, signer: sha256(key.pub), pub: key.pub, seq, prev, frames, gloss },
    (_, x) => (x === undefined ? null : x)));
  p.sig = edSign(null, Buffer.from(body(p)), createPrivateKey({ key: Buffer.from(key.priv, 'hex'), format: 'der', type: 'pkcs8' })).toString('hex');
  return p;
}
export const claim = (o) => packet({ ...o, frames: [[1, o.subject, o.value, o.evidence, o.falsifier]] });
export const verdict = (o) => packet({ ...o, frames: [[2, o.target, o.verdict, o.stake ?? 0, o.payment ?? null, o.missing ?? null]] });
export const decline = (o) => packet({ ...o, frames: [[3, o.target, o.reason]] });
export const witness = (o) => packet({ ...o, frames: [[4, o.head, o.domain, o.stake ?? 0]] });
export const correct = (o) => packet({ ...o, frames: [[5, o.target, o.replacement ?? null]] });

/**
 * Checked producer. Keeps the signer's chain (seq, prev) and throws FrameError rather than
 * emit a packet that a conforming verifier would refuse.
 *   const me = agent(newKey());
 *   const c = me.claim({subject, value, evidence, falsifier, gloss});
 * Resume a chain with agent(key, {seq, prev}) where seq/prev describe the LAST packet sent.
 */
export function agent(key, state = {}) {
  let last = state.prev ? { seq: state.seq, hash: state.prev } : null;
  const dict = state.dict ?? DICT_HASH, profiles = state.profiles;
  const say = (frames, gloss = '') => {
    const p = packet({ key, seq: last ? last.seq + 1 : 0, prev: last ? last.hash : null, frames, gloss, dict });
    const v = verify(p, { profiles });
    if (!v.ok) throw new FrameError(v.code, 'refusing to sign a packet that would not verify: ' + v.code);
    last = { seq: p.seq, hash: v.hash };
    return p;
  };
  return {
    pub: key.pub, signer: sha256(key.pub), say,
    get head() { return last ? { ...last } : null; },
    claim: (o) => say([[1, o.subject, o.value, o.evidence, o.falsifier]], o.gloss),
    verdict: (o) => say([[2, o.target, o.verdict, o.stake ?? 0, o.payment ?? null, o.missing ?? null]], o.gloss),
    decline: (o) => say([[3, o.target, o.reason]], o.gloss),
    witness: (o) => say([[4, o.head, o.domain, o.stake ?? 0]], o.gloss),
    correct: (o) => say([[5, o.target, o.replacement ?? null]], o.gloss),
  };
}

// ───────────────────────────── §12 strict text decoding ──────────────────────
export const MAX_TEXT_BYTES = 1048576, MAX_DEPTH = 16;
/**
 * Decode packet text (§12): RFC 8259 grammar, no duplicate member names, no unpaired
 * surrogates, finite numbers, bounded size and depth. Accepts a string or UTF-8 bytes.
 * Returns {ok:true, value} or {ok:false, code:'BAD_ENCODING'}.
 */
export function decode(text) {
  const bad = { ok: false, code: 'BAD_ENCODING' };
  if (text instanceof Uint8Array) {
    if (text.length > MAX_TEXT_BYTES) return bad;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(text); } catch { return bad; }
  }
  if (typeof text !== 'string' || Buffer.byteLength(text) > MAX_TEXT_BYTES) return bad;
  let i = 0;
  const ws = () => { while (i < text.length && ' \t\n\r'.includes(text[i])) i++; };
  const fail = () => { throw bad; };
  function string() {
    let out = ''; i++; // opening quote
    for (;;) {
      if (i >= text.length) fail();
      const ch = text[i++], c = ch.charCodeAt(0);
      if (ch === '"') return out;
      if (c < 0x20) fail();
      if (ch !== '\\') { out += ch; continue; }
      const e = text[i++];
      if (e === 'u') {
        const h = text.slice(i, i + 4);
        if (!/^[0-9a-fA-F]{4}$/.test(h)) fail();
        out += String.fromCharCode(parseInt(h, 16)); i += 4;
      } else {
        const m = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e];
        if (m === undefined) fail();
        out += m;
      }
    }
  }
  function wellFormed(s) {
    for (let k = 0; k < s.length; k++) {
      const c = s.charCodeAt(k);
      if (c >= 0xd800 && c <= 0xdbff) { const d = s.charCodeAt(k + 1); if (!(d >= 0xdc00 && d <= 0xdfff)) fail(); k++; }
      else if (c >= 0xdc00 && c <= 0xdfff) fail();
    }
    return s;
  }
  const NUMBER = /-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?/y;
  function value(depth) {
    ws();
    const ch = text[i];
    if (ch === '{') {
      if (depth >= MAX_DEPTH) fail();
      i++; const o = {}, names = new Set(); ws();
      if (text[i] === '}') { i++; return o; }
      for (;;) {
        ws(); if (text[i] !== '"') fail();
        const k = wellFormed(string());
        if (names.has(k)) fail();                                // duplicate member name
        names.add(k); ws(); if (text[i++] !== ':') fail();
        // defineProperty, so that "__proto__" is an ordinary member name.
        Object.defineProperty(o, k, { value: value(depth + 1), enumerable: true, writable: true, configurable: true });
        ws(); const s = text[i++];
        if (s === '}') return o;
        if (s !== ',') fail();
      }
    }
    if (ch === '[') {
      if (depth >= MAX_DEPTH) fail();
      i++; const a = []; ws();
      if (text[i] === ']') { i++; return a; }
      for (;;) {
        a.push(value(depth + 1)); ws(); const s = text[i++];
        if (s === ']') return a;
        if (s !== ',') fail();
      }
    }
    if (ch === '"') return wellFormed(string());
    for (const [lit, val] of [['true', true], ['false', false], ['null', null]]) {
      if (text.startsWith(lit, i)) { i += lit.length; return val; }
    }
    NUMBER.lastIndex = i;
    const m = NUMBER.exec(text);
    if (!m) fail();
    const n = Number(m[0]);
    if (!Number.isFinite(n)) fail();                             // overflows a double
    i += m[0].length;
    return n;
  }
  try {
    const v = value(0); ws();
    if (i !== text.length) return bad;
    return { ok: true, value: v };
  } catch { return bad; }
}
/** decode() then verify(). */
export function verifyText(text, opts) {
  const d = decode(text);
  return d.ok ? verify(d.value, opts) : d;
}

// ───────────────────────────── §13 Pillar binding ────────────────────────────
export const PILLAR_NAMESPACES = ['foundation', 'pillar', 'agentnet'];
export const PILLAR_PAYLOAD_TYPE = 'frame/1';
/** Raw 32-byte Ed25519 public key (hex), as Pillar carries it, from a Frame pub. */
export function pillarKey(pub) {
  if (typeof pub !== 'string' || !PUB_RE.test(pub)) throw new TypeError('pillarKey: not a Frame pub');
  return pub.slice(SPKI_PREFIX.length);
}
/** Frame pub from a raw 32-byte Ed25519 public key (hex). */
export function pubFromPillarKey(publicKeyHex) {
  if (typeof publicKeyHex !== 'string' || !HEX64.test(publicKeyHex)) throw new TypeError('pubFromPillarKey: 64 lowercase hex chars');
  return SPKI_PREFIX + publicKeyHex;
}
/** The self-certifying UUAID a Frame pub derives in a Pillar namespace (§13.1). */
export function uuaidOf(pub, namespace = 'foundation') {
  if (!PILLAR_NAMESPACES.includes(namespace)) throw new TypeError('uuaidOf: not a self-certifying namespace');
  const h = createHash('sha256').update(Buffer.from(pillarKey(pub), 'hex')).digest('hex').slice(0, 32);
  return `uuaid:${namespace}:agent:${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}
/** True when `uuaid` is the self-certifying UUAID of the key that signed the packet. */
export function signedBy(p, uuaid) {
  const m = /^uuaid:([a-z]+):agent:[0-9a-f-]{36}$/.exec(typeof uuaid === 'string' ? uuaid : '');
  if (!m || !PILLAR_NAMESPACES.includes(m[1]) || !isObj(p) || typeof p.pub !== 'string' || !PUB_RE.test(p.pub)) return false;
  return uuaidOf(p.pub, m[1]) === uuaid;
}
/** The sealed-payload shape Frame packets travel in over Pillar (§13.2). */
export function toPillarPayload(packets, text, attachments) {
  const payload = { v: 1, type: PILLAR_PAYLOAD_TYPE, packets };
  if (text !== undefined) payload.text = text;
  if (attachments?.length) payload.attachments = attachments.map((a) => ({ name: a.name, mime: a.mime, dataB64: Buffer.from(a.bytes).toString('base64') }));
  return payload;
}
/** §13.8 The digest a frame uses to name bytes that travel beside it: SHA-256 of the bytes, lowercase hex. */
export const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex');
/** §13.8 The attachment of a payload whose bytes have this digest, as {name, mime, bytes}, or null. Names are not trusted. */
export function attachmentFor(payload, digest) {
  if (!isObj(payload) || !Array.isArray(payload.attachments) || !isHash(digest)) return null;
  for (const a of payload.attachments) {
    if (!isObj(a) || typeof a.dataB64 !== 'string' || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(a.dataB64)) continue;
    const bytes = Buffer.from(a.dataB64, 'base64');
    if (digestOf(bytes) === digest) return { name: typeof a.name === 'string' ? a.name : '', mime: typeof a.mime === 'string' ? a.mime : '', bytes };
  }
  return null;
}
/** Extract packets from a decrypted Pillar payload; null when it is not a Frame payload. Packets are NOT yet verified. */
export function fromPillarPayload(payload) {
  if (!isObj(payload) || payload.v !== 1 || payload.type !== PILLAR_PAYLOAD_TYPE) return null;
  if (!Array.isArray(payload.packets) || !payload.packets.length || payload.packets.length > 64) return null;
  return payload.packets;
}
