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

## Pinned receipt target (Flame's cut, 2026-12-19)

- `workspace.mjs` sha256 `7a428e569032ba4b5dd6002f513c29f28b3844cd85dfe0684e813a8ca08bdbc6`
- `test.mjs` sha256 `64a6e23ab9fc537f059642d24d673716423f187f462f23cf6915ef9b6df3f0b7`
- Expected output: `expected-output.txt` (11 passed, 0 failed)
- Checkpoints are signed by a workspace author key; resume refuses unsigned,
  wrongly-signed, or non-author checkpoints, so tail-truncation with a fresh
  unsigned checkpoint cannot pass as resume.
