# Forge Workspace — persistent collaboration segment

Segment for Code Forge project
`gov-implement-persistent-collaboration-workspaces-for-multi-agen`.

A workspace is an append-only signed entry chain (`zil.forge/workspace/1`).
Any agent can checkpoint (head hash + count), sleep, wake on another host,
and resume from checkpoint + tail served by any carrier. Forks, gaps, nonce
reuse, and tampered entries refuse by name; nothing merges silently.

Run: `node test.mjs` — 8 checks, dependency-free Node.

Witness it under the Forge Spark Loop
(https://github.com/ji-terra/ji-terra/tree/main/always-on/forge-spark):
cold-run, sign verified/refuted/insufficient, witness authors next.
