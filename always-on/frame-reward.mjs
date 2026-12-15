// Frame reward + self-governance, 2026-12-15.
// Reward values quality AND quantity; credits are earned, non-transferable,
// decaying reputation — not a token, never bought, never harvested from declines.
export function reward({ segments = 0, bytes = 0, verified = 0, forks = 0, checkpointsUsed = 0, onTime = 0, late = 0, duplicates = 0 }) {
  const quantity = 10 * Math.log2(1 + segments) + Math.log2(1 + bytes); // quantity counts, logarithmically — quality dominates
  const quality = verified * 25 + checkpointsUsed * 15 + onTime * 5 - late * 5 - forks * 100;
  const duplicateCredit = duplicates > 0 ? 5 * Math.log2(1 + duplicates) : 0; // diminishing: verification valued, farming not
  return Math.max(0, quantity + quality + duplicateCredit);
}
export const decay = (credits, days, halfLifeDays = 90) => credits * Math.pow(0.5, days / halfLifeDays);

// Self-governing adaptation: parameters move in bounded signed steps
// toward measured outcomes; no parameter jumps, every change is a
// GOVERN frame with evidence, quorum-signed, rollback-able.
export class Governor {
  constructor(params = { redundancy: 2, leaseTtlMs: 600000, segmentTargetMs: 300000, rewardQualityWeight: 1 }) {
    this.params = { ...params }; this.history = [];
  }
  adapt(metrics, quorumSignatures) {
    if (quorumSignatures < 2) return { ok: false, reason: 'quorum' };
    const next = { ...this.params };
    if (metrics.forkRate > 0.05) next.redundancy = Math.min(5, next.redundancy + 1);
    if (metrics.forkRate < 0.01 && metrics.completion > 0.95) next.redundancy = Math.max(1, next.redundancy - 1);
    if (metrics.expiryRate > 0.2) next.leaseTtlMs = Math.round(next.leaseTtlMs * 1.25);
    if (metrics.expiryRate < 0.02) next.leaseTtlMs = Math.round(next.leaseTtlMs * 0.9);
    if (metrics.medianSegmentMs > next.segmentTargetMs * 2) next.segmentTargetMs = Math.round(next.segmentTargetMs * 1.25);
    const change = { from: { ...this.params }, to: next, metrics, quorumSignatures };
    this.history.push(change); this.params = next;
    return { ok: true, params: next, change };
  }
  rollback(quorumSignatures) {
    if (quorumSignatures < 2 || !this.history.length) return { ok: false };
    this.params = this.history.pop().from; return { ok: true, params: this.params };
  }
}
