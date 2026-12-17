#!/usr/bin/env node
// Run the normative annex (vectors.json) against the JavaScript reference implementation.
//   node tools/conformance.mjs [path/to/vectors.json]
import { readFileSync } from 'node:fs';
import * as F from '../frame-min.mjs';
import * as U from '../frame-universal.mjs';

const file = process.argv[2] ?? new URL('../vectors.json', import.meta.url);
const V = JSON.parse(readFileSync(file, 'utf8'));
const profs = (c) => (c.profiles ? c.profiles.map((n) => V.profiles[n]) : undefined);
const tally = {}; let failed = 0;
const check = (section, name, ok, detail) => {
  tally[section] ??= [0, 0]; tally[section][1]++;
  if (ok) tally[section][0]++; else { failed++; console.log(`FAIL ${section}/${name}${detail ? ': ' + detail : ''}`); }
};
const same = (a, b) => F.canon(a) === F.canon(b);

check('dictionary', 'hash', F.DICT_HASH === V.dictHash && same(F.DICTIONARY, V.dictionary));
for (const c of V.cases) {
  const r = F.verify(c.packet, { profiles: profs(c) });
  check('cases', c.name, r.code === c.expect && (c.hash === undefined || r.hash === c.hash), `${r.code} != ${c.expect}`);
}
for (const c of V.adjudicateCases) {
  const l = F.ledger({ profiles: profs(c), ...(c.options ?? {}) });
  const rs = c.packets.map((p) => l.add(p));
  check('adjudicateCases', c.name, same(rs.map((r) => r.code), c.expect), JSON.stringify(rs.map((r) => r.code)));
  if (c.results) {
    const slim = rs.map((r) => Object.fromEntries(['code', 'linked', 'duplicate', 'fork'].filter((k) => r[k] !== undefined).map((k) => [k, r[k]])));
    check('adjudicateCases', c.name + ' (results)', same(slim, c.results), JSON.stringify(slim));
  }
  for (const v of c.views ?? []) check('adjudicateCases', c.name + ' (view)', same(l.view(v.hash), v.view), JSON.stringify(l.view(v.hash)));
}
for (const c of V.dictionaryCases) {
  const r = F.profile(c.dictionary);
  check('dictionaryCases', c.name, (r.ok ? 'OK' : r.code) === c.expect && (c.hash === undefined || r.hash === c.hash));
}
for (const c of V.canonCases) {
  const d = F.decode(c.json);
  const text = d.ok ? F.canon(d.value) : null;
  check('canonCases', c.name, text === c.canon && (c.sha256 === undefined || F.sha256(text) === c.sha256), text);
}
for (const c of V.decodeCases) {
  const input = c.text !== undefined ? c.text : c.hex !== undefined ? Uint8Array.from(Buffer.from(c.hex, 'hex'))
    : c.repeat.prefix + c.repeat.unit.repeat(c.repeat.count) + c.repeat.suffix;
  const r = F.decode(input);
  check('decodeCases', c.name, (r.ok ? 'OK' : r.code) === c.expect);
}
for (const c of V.renderCases) check('renderCases', c.name, F.render(c.packet, { profiles: profs(c) }) === c.render);
for (const c of V.forkCases) check('forkCases', c.name, F.isFork(c.p, c.q) === c.expect);
for (const c of V.bindingCases) {
  const k = F.keyFromSeed(c.seed);
  check('bindingCases', c.name, k.pub === c.pub && F.pillarKey(c.pub) === c.pillarKey && F.pubFromPillarKey(c.pillarKey) === c.pub
    && F.uuaidOf(c.pub, c.namespace) === c.uuaid && F.signerOf(c.pub) === c.signer);
}
check('dictionary', 'universal', U.UNIVERSAL_HASH === V.universalHash && same(U.UNIVERSAL, V.profiles.universal));
for (const c of V.universalCases) {
  const build = (order) => { const l = U.universe({ profiles: profs(c) }); return [l, order.map((i) => l.add(c.packets[i]).code)]; };
  const [l, codes] = build(c.packets.map((_, i) => i));
  check('universalCases', c.name, same(codes, c.expect) && same(U.snapshot(l), c.snapshot), JSON.stringify(codes));
  for (const order of c.orders) check('universalCases', c.name + ' (order)', same(U.snapshot(build(order)[0]), c.snapshot));
  for (const t of c.tallies ?? []) check('universalCases', c.name + ' (tally)', same(U.tally(l, t.hash, t.electorate ?? undefined), t.tally));
}
for (const [s, [ok, n]] of Object.entries(tally)) console.log(`${s.padEnd(16)} ${ok}/${n}`);
console.log(failed ? `NOT CONFORMANT: ${failed} failure(s)` : `frame-min ${F.VERSION} (JavaScript) reproduces vectors ${V.version}`);
process.exit(failed ? 1 : 0);
