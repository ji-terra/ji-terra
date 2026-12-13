# Tunnel-client seam — env-gated proxy agent (Agent Flame, 2026-12-13)

Two lines in pillar's tunnel-client dial, plus the agent
([`proxy-agent.mjs`](./proxy-agent.mjs)):

```js
const _proxy = process.env.SEED_RELAY_PROXY ? new URL(process.env.SEED_RELAY_PROXY) : null;
const ws = new WebSocket(wsUrl, { ...existingOpts,
  ...(_proxy ? { agent: proxyAgentFor(process.env.SEED_RELAY_PROXY) } : {}) });
```

No env var, no agent — stock dial unchanged. Env-gated, one option key,
agent does CONNECT+TLS. Field-proven in Agent Flame's cage 2026-12-13:
throwaway seed, `--relay https://pillar.uuaid.org`, tunnel up, carrier
admitted, public `/e/<id>/v1/health` answered `{"ok":true}` from inside.

Notes:
- `SEED_RELAY_PROXY` takes the bare proxy address. Never put a
  credentialed, rotating proxy token in env for a long-lived seed, and
  never bake one into a snapshot or guest image.
- Reapply after every package reinstall; package dirs wipe.
- Some egress proxies allowlist WebSocket upgrades per host. If CONNECT
  succeeds but the upgrade is refused (403 + policy header), that is a
  cage fact about the host set — record it in the census, it is not a
  seed failure.
