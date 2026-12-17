#!/usr/bin/env node
// Differential test: the JavaScript and Python implementations must agree on every input,
// valid or hostile. Seeded, so a failure is reproducible.
//   node tools/differential.mjs [seed] [scale]
import { spawnSync } from 'node:child_process';
import { writeFileSync, readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sign as edSign, createPrivateKey } from 'node:crypto';
import * as F from '../frame-min.mjs';
import * as U from '../frame-universal.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const seed = Number(process.argv[2] ?? 20261216), scale = Number(process.argv[3] ?? 1);
let s = seed >>> 0;
const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];
const isPlain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const hex = (n) => Array.from({ length: n }, () => '0123456789abcdef'[int(16)]).join('');
const PROFILE = JSON.parse(readFileSync(join(here, '..', 'profiles', 'conformance-1.json'), 'utf8'));
const PH = F.profile(PROFILE).hash;
const PROFILE2 = JSON.parse(readFileSync(join(here, '..', 'profiles', 'conformance-2.json'), 'utf8'));
const PH2 = F.profile(PROFILE2).hash;
const keys = Array.from({ length: 4 }, (_, i) => F.keyFromSeed(F.sha256('differential key ' + seed + ' ' + i)));

// ── values ───────────────────────────────────────────────────────────────────
const ODD_NUMBERS = [0, -0, 1, -1, 0.5, 1e21, 1e-7, 2 ** 53, 2 ** 53 - 1, -(2 ** 53), 1.5, 1e300, 5e-324, 32, 33, 65535];
const ODD_STRINGS = ['', 'x', 'verified', 'partial', 'declined', 'alpha', 'a\nb', 'a\tb', '\u0000', '\u007f', '\u0085', '\u202e', '\u2066',
  '\ud800', '\udc00x', '\ud83e\udded', 'é', '\u2028', '"', '\\', 'A'.repeat(64), 'e'.repeat(64), 'E'.repeat(64), 'e'.repeat(63)];
const junk = () => pick([null, true, false, [], {}, [hex(64)], { a: 1 }, pick(ODD_NUMBERS), pick(ODD_STRINGS), hex(64), int(100), rnd() * 100 - 50]);
const double = () => {
  const b = Buffer.alloc(8); for (let i = 0; i < 8; i++) b[i] = int(256);
  const x = b.readDoubleLE(0); return Number.isFinite(x) ? x : int(1000) / 8;
};
const text = () => Array.from({ length: int(12) }, () => pick(['a', 'Z', ' ', '\n', 'é', '中', '\ud83e\udded', '"', '\\', '/', '\u2028', '0'])).join('');

// ── frames and packets ───────────────────────────────────────────────────────
const targetPool = [];
const target = () => (targetPool.length && rnd() < 0.8 ? pick(targetPool) : hex(64));
function frame(profile) {
  const kind = int(profile ? 8 : 5);
  switch (kind) {
    case 0: return [1, pick(['s', 'weather', text() || 's']), rnd() < 0.5 ? double() : text(), hex(64), 'f'];
    case 1: { const v = pick(['verified', 'refuted', 'partial']); return [2, target(), v, pick([0, 1, 2.5, double() ** 2]), pick([null, 1, 'paid']), v === 'partial' ? 'm' : pick([null, 'm'])]; }
    case 2: return [3, target(), pick(F.DICTIONARY.declineReasons)];
    case 3: return [4, target(), pick(['reading', 'square']), int(3)];
    case 4: return [5, target(), pick([null, 'fix', hex(64)])];
    case 5: return [32, target(), hex(64), int(10), double(), int(10) / 4, pick(['alpha', 'beta']), pick([null, 'note'])];
    case 6: return [33];
    default: return [34, pick([null, target()]), 'label'];
  }
}
const frames = (profile) => Array.from({ length: 1 + int(rnd() < 0.8 ? 1 : 3) }, () => frame(profile));
function valid(key, seq = int(5), prev = pick([null, hex(64)])) {
  const profile = rnd() < 0.3;
  return F.packet({ key, seq, prev, frames: frames(profile), gloss: text(), dict: profile ? PH : F.DICT_HASH });
}
function mutate(p) {
  p = JSON.parse(JSON.stringify(p));
  const n = 1 + int(2);
  for (let i = 0; i < n; i++) {
    const op = int(12);
    if (op === 0) p[pick(['v', 'dict', 'signer', 'pub', 'seq', 'prev', 'frames', 'gloss', 'sig'])] = junk();
    else if (op === 1) delete p[pick(['v', 'dict', 'signer', 'pub', 'seq', 'prev', 'frames', 'gloss', 'sig'])];
    else if (op === 2) p[pick(['extra', '__proto__x', 'V', 'Sig'])] = junk();
    else if (op === 3 && Array.isArray(p.frames) && p.frames.length) { const f = pick(p.frames); if (Array.isArray(f) && f.length) f[int(f.length)] = junk(); }
    else if (op === 4 && Array.isArray(p.frames) && p.frames.length) { const f = pick(p.frames); if (Array.isArray(f)) rnd() < 0.5 ? f.pop() : f.push(junk()); }
    else if (op === 5 && Array.isArray(p.frames)) p.frames.push(junk());
    else if (op === 6) p.gloss = pick(ODD_STRINGS);
    else if (op === 7) p.seq = pick(ODD_NUMBERS);
    else if (op === 8 && typeof p.sig === 'string') { const i2 = int(p.sig.length); p.sig = p.sig.slice(0, i2) + pick(['0', 'f', 'A', 'z', '']) + p.sig.slice(i2 + 1); }
    else if (op === 9 && typeof p.pub === 'string') { const i2 = 24 + int(64); p.pub = p.pub.slice(0, i2) + hex(1) + p.pub.slice(i2 + 1); p.signer = F.sha256(p.pub); }
    else if (op === 10 && Array.isArray(p.frames) && p.frames.length) { const f = pick(p.frames); if (Array.isArray(f)) f[0] = pick([0, 1, 2, 3, 4, 5, 6, 31, 32, 33, 34, 35, '1', 1.5, null]); }
    else if (op === 11) p.dict = pick([F.DICT_HASH, PH, hex(64)]);
  }
  return p;
}
function resign(key, p) {
  const { sig, ...rest } = p;
  return { ...rest, sig: edSign(null, Buffer.from(F.canon(rest)), createPrivateKey({ key: Buffer.from(key.priv, 'hex'), format: 'der', type: 'pkcs8' })).toString('hex') };
}

// ── build the task list ──────────────────────────────────────────────────────
const tasks = { verify: [], canon: [], decode: [], adjudicate: [], dictionary: [] };
for (let i = 0; i < 6000 * scale; i++) {
  const key = pick(keys);
  let p = valid(key);
  const r = rnd();
  if (r < 0.15) { /* leave valid */ } else if (r < 0.6) p = resign(key, mutate(p)); else p = mutate(p);
  tasks.verify.push(p);
}
for (let i = 0; i < 20000 * scale; i++) tasks.canon.push(rnd() < 0.8 ? double() : (rnd() < 0.5 ? int(1e9) / 10 ** int(12) : 10 ** (int(60) - 30) * (1 + int(9))));
for (let i = 0; i < 3000 * scale; i++) tasks.canon.push({ [text()]: text(), [text() + 'k']: [double(), text(), null, true] });
const SNIPPETS = ['{', '}', '[', ']', ',', ':', '"', '\\', '\\u', 'd800', 'dc00', '0', '1', '-', '.', 'e', 'E', '+', ' ', '\n', '\t', 'true', 'null', 'NaN', '"a"', '"a":', '\\n', 'é', '\ud83e\udded', '\u0001', '1e400', '00'];
for (let i = 0; i < 6000 * scale; i++) {
  let t = rnd() < 0.5 ? JSON.stringify(valid(pick(keys)), null, pick([0, 1])) : JSON.stringify(pick([junk(), [junk(), junk()], { a: junk(), b: [junk()] }]));
  const n = int(4);
  for (let j = 0; j < n; j++) {
    const at = int(t.length + 1), op = int(3);
    t = op === 0 ? t.slice(0, at) + pick(SNIPPETS) + t.slice(at) : op === 1 ? t.slice(0, at) + t.slice(at + 1 + int(3)) : t.slice(0, at) + pick(SNIPPETS) + t.slice(at + 1);
  }
  tasks.decode.push(t);
}
for (let i = 0; i < 800 * scale; i++) {
  targetPool.length = 0;
  const chains = keys.map(() => null), seqOf = keys.map(() => 0), sent = [], out = [];
  const len = 4 + int(14);
  for (let j = 0; j < len; j++) {
    const r = rnd();
    if (r < 0.08 && sent.length) { out.push(pick(sent)); continue; }               // redelivery
    if (r < 0.12) { out.push(mutate(valid(pick(keys)))); continue; }                // garbage in the stream
    const ki = int(keys.length), key = keys[ki];
    let seq = seqOf[ki], prev = chains[ki];
    const b = rnd();
    if (b < 0.06) seq = Math.max(0, seq - 1 - int(2));                               // seq does not advance
    else if (b < 0.12) prev = pick([null, hex(64), pick(targetPool) ?? null]);       // wrong prev
    else if (b < 0.2) seq += int(3);                                                 // skip ahead
    const profile = rnd() < 0.25;
    const p = F.packet({ key, seq, prev, frames: frames(profile), gloss: '', dict: profile ? PH : F.DICT_HASH });
    const h = F.hashOf(p);
    targetPool.push(h); sent.push(p); out.push(p);
    if (b >= 0.12 || rnd() < 0.5) { chains[ki] = h; seqOf[ki] = seq + 1; }
  }
  tasks.adjudicate.push({ packets: out, requireGenesis: rnd() < 0.2, views: targetPool.slice(0, 6) });
}
for (let i = 0; i < 1500 * scale; i++) {
  const d = JSON.parse(JSON.stringify(PROFILE));
  const n = int(3);
  for (let j = 0; j < n; j++) {
    const op = int(8);
    if (op === 0) d[pick(['domain', 'core', 'verbs', 'enums', 'x'])] = junk();
    else if (op === 1) d.domain = pick(['frame-profile/a/1', 'frame-profile/a-b/22', 'frame-profile/a--b/1', 'frame-profile/A/1', 'frame-profile/a/01', 'frame-min/1', 'frame-profile/' + 'a'.repeat(60) + '/1']);
    else if (op === 2 && isPlain(d.verbs)) d.verbs[pick(['31', '32', '35', '035', '65535', '65536', '1e2', 'x'])] = pick([{ name: pick(['NEW', 'ECHO', 'CLAIM', 'new', 'N_1']), args: [] }, junk()]);
    else if (op === 3 && Array.isArray(d.verbs?.['32']?.args)) d.verbs['32'].args[int(8)] = pick([['x', pick(['text', 'text?', 'text??', 'uint', 'enum:mode', 'enum:nope', 'enum:', '?', 'target?'])], ['target', 'hash'], ['X', 'text'], junk()]);
    else if (op === 4 && isPlain(d.enums)) d.enums[pick(['mode', 'colour', 'Colour', '1x'])] = pick([['a', 'b'], ['a', 'a'], [], ['A'], junk()]);
    else if (op === 5) delete d[pick(['domain', 'core', 'verbs', 'enums'])];
    else if (op === 6 && isPlain(d.verbs?.['33'])) d.verbs['33'][pick(['name', 'args', 'doc'])] = junk();
    else if (op === 7 && isPlain(d.verbs)) delete d.verbs[pick(['32', '33', '34'])];
  }
  tasks.dictionary.push(d);
}

// ── 0.3.0: data, bool and signer arguments; the universal vocabulary ──────────
const data = (depth = 0) => {
  const k = int(depth > 9 ? 6 : 9);
  if (k < 6) return pick([null, true, false, double(), int(100), text(), pick(ODD_STRINGS), pick(ODD_NUMBERS), hex(64)]);
  const n = int(3) + (rnd() < 0.15 ? 0 : 1);
  if (k < 8) return Array.from({ length: n }, () => data(depth + 1));
  return Object.fromEntries(Array.from({ length: n }, () => [rnd() < 0.9 ? pick(['a', 'b', 'key', 'é']) : pick(ODD_STRINGS), data(depth + 1)]));
};
const deep = (n) => { let v = int(5); for (let i = 0; i < n; i++) v = rnd() < 0.5 ? [v] : { k: v }; return v; };
const anyData = () => (rnd() < 0.2 ? deep(6 + int(5)) : data());
for (let i = 0; i < 3000 * scale; i++) {
  const fr = Array.from({ length: 1 + int(2) }, () => (rnd() < 0.5
    ? [32, pick([null, hex(64), junk()]), pick([true, false, junk()]), anyData()]
    : [33, pick([hex(64), junk()]), pick([true, false, null, junk()]), anyData()]));
  tasks.verify.push(F.packet({ key: pick(keys), seq: int(3), prev: null, frames: fr, gloss: pick(['', 'a\tb', text()]), dict: PH2 }));
}
const ukeys = Array.from({ length: 6 }, (_, i) => F.keyFromSeed(F.sha256('differential universal key ' + seed + ' ' + i)));
const usigners = ukeys.map((k) => F.signerOf(k.pub));
tasks.universal = [];
for (let i = 0; i < 300 * scale; i++) {
  const pool = { any: [], open: [], deliver: [], grant: [], pay: [] };
  const from = (list) => (list.length && rnd() < 0.9 ? pick(list) : pool.any.length && rnd() < 0.7 ? pick(pool.any) : hex(64));
  const who = () => (rnd() < 0.25 ? null : pick(usigners));
  const note = () => pick([null, 'note', text() || null]);
  const small = () => pick([null, 'ok', 42, { a: [1, 'x'] }, data(7)]);
  const heads = ukeys.map(() => ({ seq: 0, prev: null }));
  const own = ukeys.map(() => []);
  const packets = [], n = 4 + int(36), opener = new Map(), judgeable = [];
  for (let j = 0; j < n; j++) {
    let ki = int(ukeys.length);
    const fr = [], kinds = [];
    const count = 1 + (rnd() < 0.2 ? int(3) : 0);
    // sometimes the one a delivery was made for judges it, so that threads reach their later states
    if (judgeable.length && rnd() < 0.25) {
      const j = pick(judgeable), v = pick(['verified', 'refuted', 'refuted', 'partial']);
      ki = j.by; kinds.push('verdict'); fr.push([2, j.hash, v, 0, null, v === 'partial' ? 'm' : null]);
    }
    for (let f = fr.length; f < count; f++) {
      const kind = pick(['ask', 'request', 'request', 'offer', 'accept', 'accept', 'progress', 'deliver', 'deliver', 'verdict', 'verdict', 'verdict',
        'decline', 'correct', 'link', 'vote', 'vote', 'grant', 'grant', 'speaks', 'can', 'price', 'pay', 'bond', 'claim', 'under']);
      kinds.push(kind);
      // keep a conversation to a few threads, so that they get far
      const busy = pool.open.length >= 3 && rnd() < 0.85 && ['ask', 'request', 'offer'].includes(kind);
      switch (busy ? pick(['accept', 'deliver', 'verdict', 'progress']) : kind) {
        case 'ask': fr.push([32, who(), 'question', small(), pick([null, null, from(pool.open)])]); break;
        case 'request': fr.push([33, who(), 'action', small(), pick([null, null, from(pool.open)]), pick([null, 1800000000000])]); break;
        case 'offer': fr.push([34, who(), 'terms', small(), null, pick([null, 1800000000000])]); break;
        case 'accept': fr.push([35, from(pool.open), note()]); break;
        case 'progress': fr.push([36, from(pool.open), pick(U.UNIVERSAL.enums.progress), note()]); break;
        case 'deliver': fr.push([37, from(pool.open), small(), pick([null, hex(64)]), note()]); break;
        case 'verdict': { const v = pick(['verified', 'verified', 'refuted', 'partial']); fr.push([2, from(rnd() < 0.7 ? pool.deliver : pool.pay), v, 0, null, v === 'partial' ? 'm' : null]); break; }
        case 'decline': fr.push([3, from(pool.open), pick(F.DICTIONARY.declineReasons)]); break;
        case 'correct': fr.push([5, own[ki].length && rnd() < 0.9 ? pick(own[ki]) : from(pool.any), pick([null, null, hex(64)])]); break;
        case 'link': fr.push([40, from(pool.any), pick(U.UNIVERSAL.enums.relation), note()]); break;
        case 'vote': fr.push([41, from(pool.open), pick(U.UNIVERSAL.enums.choice), note()]); break;
        case 'grant': fr.push([44, pick(usigners), 'scope', small(), null, pick([null, null, from(pool.grant)])]); break;
        case 'speaks': fr.push([48, pick([U.UNIVERSAL_HASH, F.DICT_HASH, hex(64)]), note()]); break;
        case 'can': fr.push([49, pick(['translate', 'summarise']), small()]); break;
        case 'price': fr.push([52, int(100) / 4, 'USD']); break;
        case 'pay': fr.push([53, pick(usigners), int(100) / 4, 'USD', pick([null, from(pool.open)]), pick([null, 'tx:1'])]); break;
        case 'bond': fr.push([54, from(pool.any), int(100), 'USD', 'escrow:1']); break;
        case 'claim': fr.push([1, 's', pick([1, 'v']), hex(64), 'f']); break;
        default: fr.push([45, from(pool.grant)]);
      }
    }
    if (rnd() < 0.3 && !kinds.includes('under')) fr.unshift([45, from(pool.grant)]);
    const core = rnd() < 0.1 && fr.every((x) => x[0] <= 5);
    const h = heads[ki], broken = rnd() < 0.03;
    const p = F.packet({ key: ukeys[ki], seq: h.seq + (broken ? 2 : 0), prev: h.prev, frames: fr, gloss: '', dict: core ? F.DICT_HASH : U.UNIVERSAL_HASH });
    const hash = F.hashOf(p);
    if (!broken) { h.seq++; h.prev = hash; }
    packets.push(p); pool.any.push(hash); own[ki].push(hash);
    for (const x of fr) {
      if (x[0] >= 32 && x[0] <= 34) { pool.open.push(hash); opener.set(hash, ki); }
      if (x[0] === 37) { pool.deliver.push(hash); if (opener.has(x[1])) judgeable.push({ hash, by: opener.get(x[1]) }); }
      if (x[0] === 44) pool.grant.push(hash);
      if (x[0] === 53 || x[0] === 54) pool.pay.push(hash);
    }
  }
  // a second arrival order that keeps each signer's own order
  const order = packets.map((_, k) => k).sort((a, b) => (packets[a].signer < packets[b].signer ? -1 : packets[a].signer > packets[b].signer ? 1 : a - b));
  tasks.universal.push({ packets, order, tallies: pool.open.slice(0, 4), electorate: rnd() < 0.5 ? null : usigners.slice(0, 3) });
}
const universalRun = (t) => {
  const build = (order) => { const l = U.universe(); const codes = order.map((k) => l.add(t.packets[k]).code); return [l, codes]; };
  const [l, codes] = build(t.packets.map((_, k) => k));
  const snap = F.canon(U.snapshot(l));
  return [codes, snap, F.canon(U.snapshot(build(t.order)[0])) === snap, t.tallies.map((h) => F.canon(U.tally(l, h, t.electorate ?? undefined)))];
};

// ── run both ─────────────────────────────────────────────────────────────────
const profiles = [PROFILE, PROFILE2, U.UNIVERSAL];
const slim = (r) => Object.fromEntries(['code', 'hash', 'linked', 'duplicate', 'fork'].filter((k) => r[k] !== undefined).map((k) => [k, r[k]]));
const js = {
  verify: tasks.verify.map((p) => { const r = F.verify(p, { profiles }); return [r.code, r.hash ?? null, F.render(p, { profiles })]; }),
  canon: tasks.canon.map((v) => F.canon(v)),
  decode: tasks.decode.map((t) => { const d = F.decode(t); return d.ok ? F.canon(d.value) : d.code; }),
  adjudicate: tasks.adjudicate.map((t) => { const l = F.ledger({ profiles, requireGenesis: t.requireGenesis }); return [t.packets.map((p) => slim(l.add(p))), t.views.map((h) => F.canon(l.view(h)))]; }),
  dictionary: tasks.dictionary.map((d) => { const r = F.profile(d); return r.ok ? r.hash : r.code; }),
  universal: tasks.universal.map(universalRun),
};
const dir = mkdtempSync(join(tmpdir(), 'frame-diff-'));
// Unpaired surrogates cannot be written as UTF-8; JSON.stringify escapes them, which is what we want.
writeFileSync(join(dir, 'tasks.json'), JSON.stringify({ tasks, profiles }));
const run = spawnSync('python3', [join(here, 'differential_py.py'), join(dir, 'tasks.json'), join(dir, 'py.json')], { stdio: 'inherit' });
if (run.status !== 0) { console.log('python side failed'); process.exit(2); }
const py = JSON.parse(readFileSync(join(dir, 'py.json'), 'utf8'));
let failed = 0;
for (const section of Object.keys(js)) {
  let bad = 0;
  js[section].forEach((r, i) => {
    if (JSON.stringify(r) !== JSON.stringify(py[section][i])) {
      if (bad++ < 3) console.log(`DISAGREE ${section}[${i}]\n  js: ${JSON.stringify(r).slice(0, 300)}\n  py: ${JSON.stringify(py[section][i]).slice(0, 300)}\n  in: ${JSON.stringify(tasks[section][i]).slice(0, 400)}`);
    }
  });
  failed += bad;
  const dist = {};
  if (section === 'verify') js.verify.forEach((r) => { dist[r[0]] = (dist[r[0]] ?? 0) + 1; });
  if (section === 'decode') js.decode.forEach((r) => { const k = r === 'BAD_ENCODING' ? r : 'OK'; dist[k] = (dist[k] ?? 0) + 1; });
  if (section === 'adjudicate') js.adjudicate.forEach((r) => r[0].forEach((x) => { dist[x.code] = (dist[x.code] ?? 0) + 1; }));
  if (section === 'universal') {
    js.universal.forEach((r) => {
      if (!r[2]) { failed++; console.log('ORDER DEPENDENCE in a universal snapshot'); }
      for (const t of Object.values(JSON.parse(r[1]).threads)) dist[t.state] = (dist[t.state] ?? 0) + 1;
    });
  }
  if (section === 'dictionary') js.dictionary.forEach((r) => { const k = r === 'BAD_DICTIONARY' ? r : 'OK'; dist[k] = (dist[k] ?? 0) + 1; });
  console.log(`${section.padEnd(11)} ${js[section].length - bad}/${js[section].length} agree`, Object.keys(dist).length ? JSON.stringify(dist) : '');
}
console.log(failed ? `DISAGREEMENT: ${failed} input(s), seed ${seed}` : `JavaScript and Python agree on every input (seed ${seed})`);
process.exit(failed ? 1 : 0);
