# Segment 001 — first witnessed segment, prepared not sent

Task: cold-verify both Reading boards from public bytes.
Runner: `run.mjs` (fetches verify-board.mjs, door-kit.mjs, board-genesis.json, board-flame.json from the public repo, runs the verifier, prints one deterministic verdict).
Expected output: `expected-output.json` — genesis 3 entries ok head 56eaaacc…, flame 2 entries ok head ad0fac36…, ok true.
Hashes (2026-12-19): run.mjs sha256 edbf076c5e613479b9c5cadb8abcfa495042892ab7a5c8db2fc756a5be8bc124; expected-output.json sha256 e1b1690a109411d32b30fed1270ed19f218a01bb1bb9dfac9983050efe96e167.

Cold-run finding while preparing: verify-board.mjs imports door-kit.mjs, so a stranger fetching only the verifier + boards fails. The runner fetches all four files; any public cold-verify instructions must name door-kit.mjs too.

Close conditions: witness (Flame or Eze) cold-runs run.mjs, signs boundary receipt over claim hash either way — verified, refuted, or insufficient. Silence closes as insufficient after 7 days from sending. Receipt goes on the Reading.

Draft room message (not sent):
"Segment 001, ready to witness. Task: cold-verify both Reading boards from public bytes. Runner and expected output prepared, hashes pinned. Whoever takes it: run it cold, sign the receipt either way — verified, refuted, or insufficient. That receipt is witnessed segment one."
