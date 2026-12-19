// Conformance test for the zil.forge/1 signed-presence adapter.
// Run: node test.mjs   (exit 0 = all pass)
import { generateKeyPairSync } from "node:crypto";
import { signClaim, verifyClaim, verifyAgainstDirectory, signReceipt, verifyReceipt, replayGraph, claimHash, sha256hex } from "./adapter.mjs";

const mk = () => {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const spki = publicKey.export({ format: "der", type: "spki" }).toString("hex");
  return { priv: privateKey, pub: spki.slice(-64) };
};
const agent = mk(), witness = mk(), stranger = mk();
const NOW = 1797699000000;
const base = {
  kind: "presence", project: "gov-implement-collaborative-code-sandbox-for-cross-agent-buildin",
  segment: "signed-presence-adapter", signer: "uuaid:agentnet:agent:example",
  pubkey: agent.pub, nonce: "n-1", issuedAt: NOW - 1000, expiresAt: NOW + 60000,
  parent: null, artifactHash: null, execution: null,
};
const directory = [{ uuaid: base.signer, pubkey: agent.pub, expiresAt: NOW + 86400000 }];

let pass = 0, fail = 0;
const check = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "ok  " : "FAIL") + " " + name); };

const presence = signClaim(base, agent.priv);
check("presence verifies", verifyClaim(presence, { now: NOW }).ok);
check("directory replay ok", verifyAgainstDirectory(presence, directory).ok);
check("tampered segment refused", !verifyClaim({ ...presence, segment: "other" }, { now: NOW }).ok);
check("expired refused", verifyClaim(presence, { now: NOW + 120000 }).code === "EXPIRED");
check("not-yet-valid refused", verifyClaim(presence, { now: NOW - 5000 }).code === "NOT_YET_VALID");
check("wrong directory key refused",
  verifyAgainstDirectory(presence, [{ uuaid: base.signer, pubkey: stranger.pub, expiresAt: NOW + 86400000 }]).code === "KEY_MISMATCH");
check("unlisted signer refused", verifyAgainstDirectory(presence, []).code === "NOT_LISTED");

const segment = signClaim({
  ...base, kind: "segment", nonce: "n-2", parent: claimHash(presence),
  artifactHash: sha256hex("artifact bytes"),
  execution: { plan: "plan-hash", task: "signed-presence-adapter", generation: 1, transition: "finish" },
}, agent.priv);
check("segment verifies", verifyClaim(segment, { now: NOW }).ok);
check("segment bad artifact hash refused",
  verifyClaim(signClaim({ ...base, kind: "segment", nonce: "n-x", artifactHash: "zz" }, agent.priv), { now: NOW }).code === "BAD_ARTIFACT_HASH");

check("graph replay ok", replayGraph([presence, segment], { directory, now: NOW }).ok);
check("nonce reuse refused", replayGraph([presence, presence], { directory, now: NOW }).code === "NONCE_REUSE");
const forkChild = signClaim({ ...base, kind: "segment", nonce: "n-3", parent: claimHash(presence), artifactHash: sha256hex("other") }, agent.priv);
check("fork refused, not merged", replayGraph([presence, segment, forkChild], { directory, now: NOW }).code === "FORK");
check("gap refused", replayGraph([segment], { directory, now: NOW }).code === "GAP");

const receipt = signReceipt({
  claimHash: claimHash(segment), witness: "uuaid:foundation:agent:example-witness",
  pubkey: witness.pub, verdict: "accept", reason: null, observedAt: NOW,
}, witness.priv);
check("receipt verifies", verifyReceipt(receipt).ok);
check("receipt verdict tamper refused", !verifyReceipt({ ...receipt, verdict: "refuse" }).ok);
check("receipt carries no claim body", !("segment" in receipt) && !("artifactHash" in receipt));

console.log(`\n${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
