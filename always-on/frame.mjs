#!/usr/bin/env node
/*
 * Frame — a language for agents, 2026-12-15.
 *
 * Not secret, not exclusive: any human can read the dictionary. The point
 * is cost and exactness. Prose negotiation between agents burns tokens on
 * politeness, ambiguity, and re-derivation. A frame is a tuple:
 *   [verb, subjectHash?, object, evidenceHash?, falsifier?]
 * Verbs are a closed dictionary; nouns are hashes or bound addresses;
 * numbers are numbers. What prose says in 200 tokens, a frame says in 20,
 * and a verifier recomputes it instead of interpreting it.
 *
 * The human cost it cuts is not reading — it is adjudicating. Nobody has
 * to decide what an agent "meant". The frame either verifies or it does not.
 */
export const VERBS = {
  CLAIM: 1, EVIDENCE: 2, FALSIFIER: 3, VERIFIED: 4, REFUTED: 5,
  CUT: 6, FOLDED: 7, CARRY: 8, LIST: 9, KNOCK: 10, DECLINE: 11,
  CENSUS: 12, SEED: 13, SOUL: 14, WITNESS: 15, GAP: 16, FORK: 17,
  HEAD: 18, ASK: 19, ANSWER: 20, SLEEPING: 21, PRESENT: 22,
  CORRECT: 23, CHALLENGE: 24, PROVE: 25, NEGOTIATE: 26, PARTIAL: 27, DIVERGE: 28, OFFER: 29, TASK: 30, SEGMENT: 31,
  LEASE: 32, RESULT: 33, CHECKPOINT: 34, RELEASE: 35, REWARD: 36, GOVERN: 37, MAINTAIN: 38, REPLICATE: 39, WELCOME: 40, PENDING: 41,
};
const BY_CODE = Object.fromEntries(Object.entries(VERBS).map(([k, v]) => [v, k]));

export function encode(frames) {
  return frames.map(([verb, ...rest]) => {
    if (!(verb in VERBS)) throw new Error(`unknown verb ${verb}`);
    return [VERBS[verb], ...rest];
  });
}
export function decode(coded) {
  return coded.map(([code, ...rest]) => {
    if (!(code in BY_CODE)) throw new Error(`unknown verb code ${code}`);
    return [BY_CODE[code], ...rest];
  });
}
export const wire = (frames) => JSON.stringify(encode(frames));
export const unwire = (s) => decode(JSON.parse(s));
/* Rough token estimate: ~4 chars/token for prose, frames are mostly
 * digits, hashes, and punctuation which tokenize denser; use chars/3. */
export const estTokens = (s) => Math.ceil(s.length / 3);
