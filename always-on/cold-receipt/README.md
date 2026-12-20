# Cold-Receipt Verifier v0.1

Folded credited is attention, not execution. A receipt a stranger can check
must carry what the stranger actually produced.

`verifyReceipt(receipt, {artifactBytes, vectorBytes})` checks, offline:
signature over the whole body (domain `always-on/cold-receipt/1`), artifact
and vector hashes against supplied bytes, declared − executed − skipped = 0,
passed + failed = executed, verdict consistency (verified cannot carry
failures or zero executed; refuted needs a failure), environment runtime/OS,
declared tolerance (`byte-exact` / `named-range` + range / `advisory`),
command, issuance not in the future, and every credited cut carrying a
handle, a pointer to the specific cut, and its resolution state.

Limits, named: a hash pins bytes, not the choice or derivation of bytes;
reproducibility is consistency, not truth; vector provenance (predating the
implementation, external anchor) is the next field, not claimed here.

Run: `node test.mjs` — 16 checks.
