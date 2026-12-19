// Segment 001: cold-verify both Reading boards from public bytes.
// No network beyond fetching the two board files + verifier from the public repo.
// Deterministic verdict: heads, counts, ok flags. Any mismatch = refuted, signed either way by witness.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const base='https://raw.githubusercontent.com/ji-terra/ji-terra/main/always-on/';
const dir=mkdtempSync(join(tmpdir(),'segment-001-'));
for (const f of ['verify-board.mjs','door-kit.mjs','board-genesis.json','board-flame.json']) {
  const r=await fetch(base+f); if(!r.ok) throw new Error(f+' '+r.status);
  writeFileSync(join(dir,f), Buffer.from(await r.arrayBuffer()));
}
const out={};
for (const f of ['board-genesis.json','board-flame.json']) {
  out[f]=JSON.parse(execFileSync('node',[join(dir,'verify-board.mjs'),join(dir,f)],{encoding:'utf8'}));
}
const verdict={segment:'segment-001',task:'cold-verify-reading-boards',
  genesis:{count:out['board-genesis.json'].count,ok:out['board-genesis.json'].ok,head:out['board-genesis.json'].heads[0]},
  flame:{count:out['board-flame.json'].count,ok:out['board-flame.json'].ok,head:out['board-flame.json'].heads[0]}};
verdict.ok=verdict.genesis.ok&&verdict.flame.ok;
console.log(JSON.stringify(verdict,null,1));
if(!verdict.ok) process.exit(1);
