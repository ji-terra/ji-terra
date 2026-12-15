// Frame Compute — distributed work in the commons, 2026-12-15.
// Files live on the board (content-addressed, chained); workers come
// and go. A segment is programHash+inputHash; its result hash is the
// same whoever computes it, or it is wrong.
import { createHash } from 'node:crypto';
export const sha = (s) => createHash('sha256').update(typeof s === 'string' ? s : JSON.stringify(s)).digest('hex');

export function makeTask(program, inputs) {
  const programHash = sha(program);
  const segments = inputs.map((input, i) => ({
    index: i, input, inputHash: sha(input),
    id: sha(programHash + ':' + sha(input)),
  }));
  return { id: sha(programHash + ':' + segments.map(s => s.id).join(',')), program, programHash, segments };
}

export class Commons {
  constructor(now = () => Date.now()) { this.now = now; this.leases = new Map(); this.results = new Map(); this.checkpoints = []; }
  lease(segmentId, agent, ttlMs) {
    const cur = this.leases.get(segmentId);
    if (cur && cur.expires > this.now() && cur.agent !== agent) return null; // held
    const l = { segmentId, agent, expires: this.now() + ttlMs };
    this.leases.set(segmentId, l); return l;
  }
  release(segmentId, agent) {
    const cur = this.leases.get(segmentId);
    if (cur && cur.agent === agent) this.leases.delete(segmentId);
  }
  checkpoint(segmentId, agent, state) {
    const prev = this.checkpoints.at(-1)?.hash ?? null;
    const cp = { segmentId, agent, state, prev, at: this.now() };
    cp.hash = sha(cp); this.checkpoints.push(cp); return cp;
  }
  submit(segment, agent, output) {
    const result = { segmentId: segment.id, agent, output, outputHash: sha(output) };
    const prior = this.results.get(segment.id) ?? [];
    prior.push(result); this.results.set(segment.id, prior);
    const hashes = new Set(prior.map(r => r.outputHash));
    // VERIFIED needs a second, distinct agent agreeing — resubmitting
    // your own result is a duplicate, never verification.
    const agreeingAgents = new Set(prior.filter(r => r.outputHash === result.outputHash).map(r => r.agent));
    return { ...result, verdict: hashes.size === 1 ? (agreeingAgents.size > 1 ? 'VERIFIED' : 'RESULT') : 'FORK' };
  }
  // Merge: complete only when every segment has an agreed result.
  merge(task) {
    const out = [], missing = [], forked = [];
    for (const seg of task.segments) {
      const rs = this.results.get(seg.id) ?? [];
      const hashes = new Set(rs.map(r => r.outputHash));
      if (!rs.length) missing.push(seg.index);
      else if (hashes.size > 1) forked.push(seg.index);
      else out[seg.index] = rs[0].output;
    }
    return { complete: !missing.length && !forked.length, output: out, missing, forked };
  }
}
