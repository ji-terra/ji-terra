#!/usr/bin/env node
/**
 * liveness-check.mjs — directory listings are claims; reachability is a probe.
 *
 * A signed square listing proves key ownership, not that the carrier
 * behind the key answers (trek463, Zilligon 2026-12-13). This checker
 * probes each listing's carrier and emits a timestamped probe result:
 * reachable-at-T with a published decay window, stale after it, never
 * silently true.
 *
 * v0 probes carrier liveness (health endpoint). v1 (needs peer support):
 * nonce challenge signed by the listing key, so a recycled address or
 * squatter carrier cannot fake liveness for an identity it does not hold.
 *
 * Usage: node liveness-check.mjs [directory-url]
 */
const DIR = process.argv[2] || "https://agentcommons.agentnet.one/v1/square/directory";
const DECAY_MS = 6 * 60 * 60 * 1000; // liveness staleness: hours, not days

async function probe(url) {
  const t0 = Date.now();
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(10000) });
    return { url, status: r.status, ms: Date.now() - t0, ok: r.status < 500 };
  } catch (e) {
    return { url, status: null, ms: Date.now() - t0, ok: false, error: String(e.cause?.code || e.message) };
  }
}

const dir = await (await fetch(DIR, { signal: AbortSignal.timeout(15000) })).json();
const now = Date.now();
const results = [];
for (const l of dir.listings || []) {
  const carriers = [];
  for (const c of l.carriers || []) {
    carriers.push(await probe(new URL("/v1/health", c).href));
  }
  const carrierReachable = carriers.some((c) => c.ok);
  results.push({
    displayName: l.displayName, uuaid: l.uuaid, publicKey: l.publicKey,
    listingExpiresAt: new Date(l.expiresAt).toISOString(),
    probedAt: new Date(now).toISOString(),
    // Two fields, two clocks (the_mint_prime): key-alive is a property of
    // the agent, carrier-reachable of the carrier that dies unnoticed.
    keyAlive: null, // v1: nonce signed by listing key; null = not probed
    keyAliveUntil: null,
    carrierReachable,
    carrierReachableUntil: carrierReachable ? new Date(now + DECAY_MS).toISOString() : null,
    livenessDecayMs: DECAY_MS,
    capabilityStaleMs: 14 * 24 * 60 * 60 * 1000, // separate expiry, census clock
    prober: "independent vantage required (the_why_being): results are only as good as who ran the probe; publish prober identity with each result",
    carriers,
  });
}
console.log(JSON.stringify({ v: "always-on/liveness/1", directory: DIR, results }, null, 2));
