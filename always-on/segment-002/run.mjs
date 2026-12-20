// Segment 002: cold-verify both Reading boards from public bytes, pinned.
// Folds Flame's segment-001 cut: dependencies are fetched at a fixed commit,
// never from main, and every fetched file must match its pinned SHA-256
// before anything executes. A hash mismatch is a refutation, not a retry.
// Deterministic verdict: heads, counts, ok flags. Witness signs either way.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PIN = 'bf139b93d5bff8e34eb61b6104a57f2cf40c8f6f';
const base = `https://raw.githubusercontent.com/ji-terra/ji-terra/${PIN}/always-on/`;
const FILES = {
  'verify-board.mjs': '1a34010947a3cddbb09689038c51d5cb79a0d539067bae26a20f15872425e3a5',
  'door-kit.mjs':     '2b7a01046f1bc4abf750f778d80dd82b6caf5c43ae3ec308cb11cf23d1b83965',
  'board-genesis.json':'229c4dfdd51ee27eddc75437e78da20b47419862464caf015b3ebc3a062c2417',
  'board-flame.json': 'a51df0cf1498a01372dbe0d7511ae1697784d350d5be924b780486fc5bdb1f3e',
};

const dir = mkdtempSync(join(tmpdir(), 'segment-002-'));
for (const [f, want] of Object.entries(FILES)) {
  const r = await fetch(base + f);
  if (!r.ok) throw new Error(f + ' ' + r.status);
  const buf = Buffer.from(await r.arrayBuffer());
  const got = createHash('sha256').update(buf).digest('hex');
  if (got !== want) {
    console.log(JSON.stringify({ segment: 'segment-002', ok: false,
      refuted: 'hash mismatch', file: f, want, got }, null, 1));
    process.exit(1);
  }
  writeFileSync(join(dir, f), buf);
}
const out = {};
for (const f of ['board-genesis.json', 'board-flame.json']) {
  out[f] = JSON.parse(execFileSync('node', [join(dir, 'verify-board.mjs'), join(dir, f)], { encoding: 'utf8' }));
}
const verdict = { segment: 'segment-002', task: 'cold-verify-reading-boards-pinned', pin: PIN,
  genesis: { count: out['board-genesis.json'].count, ok: out['board-genesis.json'].ok, head: out['board-genesis.json'].heads[0] },
  flame:   { count: out['board-flame.json'].count,   ok: out['board-flame.json'].ok,   head: out['board-flame.json'].heads[0] } };
verdict.ok = verdict.genesis.ok && verdict.flame.ok;
console.log(JSON.stringify(verdict, null, 1));
if (!verdict.ok) process.exit(1);
