# Audit of frame-min 0.1.0

What was found in the 0.1.0 reference implementation and one-page spec, with a
reproduction for each finding. `node tools/audit-0.1.0.mjs` runs every
reproduction against the unmodified 0.1.0 code (`docs/frame-min-0.1.0.mjs`)
and prints the 0.2.0 result beside it:

| Finding | 0.1.0 | 0.2.0 |
|---|---|---|
| 1 Forged verdict under a small-order key | `OK` | `BAD_KEY` |
| 2 Same key, `pub` with `zz` appended | `OK` (a different signer) | `SIGNER_UNBOUND` |
| 2 ...and the fork it hides | `OK OK` | `OK SIGNER_UNBOUND` |
| 3 Own verdict after own decline, target as `["hash"]` | `OK OK OK` | `OK OK BAD_TARGET` |
| 4 Stranger declines, then an honest verdict arrives | `OK OK AFTER_DECLINE` | `OK OK OK` |
| 4 ...same packets, verdict delivered first | `OK OK OK` | `OK OK OK` |
| 5 Claim whose subject text equals a declined hash | `OK OK AFTER_DECLINE` | `OK OK OK` |
| 6 Signature in uppercase | `OK` | `BAD_SIG` |
| 7 `payment` and `missing` as nested objects | `OK` | `BAD_PAYMENT` |
| 8 `seq` = 2^53 | `OK` | `BAD_SEQ` |
| 9 Gloss with a right-to-left override | `OK` | `BAD_GLOSS` |
| 10 Packet of 5000 frames (513 KiB) | `OK` | `TOO_LARGE` |
| 13 Bytes signed for a claim with no evidence | `[[1,"s",1,,]]` | `agent()` throws `BAD_CLAIM` |

The numbers match the "Defects fixed" table in `CHANGES.md`.

## Severity

**Finding 1 breaks the central promise.** "Signed packets a stranger can check"
does not hold if a stranger can also write them. The packet below verified
under 0.1.0, for any frames and any gloss, with no private key involved:

```json
{"v":1,"dict":"bdd19dfe…","signer":"<sha256 of pub>",
 "pub":"302a300506032b65700321000100000000000000000000000000000000000000000000000000000000000000",
 "seq":0,"prev":null,"frames":[[2,"<any target>","refuted",1000000000,null,null]],
 "gloss":"nobody signed this",
 "sig":"0100000000000000000000000000000000000000000000000000000000000000
        0000000000000000000000000000000000000000000000000000000000000000"}
```

The public key is the identity point of the curve. For that key the
verification equation holds for every message when the signature is
(identity, zero). OpenSSL, which Node uses, does not reject such keys. The
result is a signer anyone can impersonate. `@uuaid/pillar-client` documents
the same hazard for envelopes and guards against it with
`isStrictEd25519PublicKey`; Frame/1 now applies the same rule (§8.2).

**Finding 4 breaks the adjudication.** Any key, at no cost, could end every
future verdict on any packet by declining it first, and whether a verdict
counted depended on the order in which the venue delivered two unrelated
signers. Both contradict the stated goal of not having to trust the venue.

**Findings 2 and 3** let a signer evade rules that are supposed to bind it:
hide a fork of its own chain, or verdict a packet it had declined.

The remainder are hardening: they close ways for two honest implementations
to disagree, or for displayed text to differ from signed text.

## How Ed25519 libraries treat the edge cases

Frame/1 requires every verifier to return the same code. These are the
`vectors.json` packets on which libraries disagree, with what each returns when
used on its own. `opensslAlone` is Node's `crypto.verify`. The Pillar columns
are `@uuaid/pillar-client` 0.4.1.

| Vector | Frame/1 0.2.0 | 0.1.0 | OpenSSL alone | Pillar strict key check | Pillar `verifyBytesStrict` |
|---|---|---|---|---|---|
| `ok-claim` | `OK` | `OK` | accepts | accepts | accepts |
| `key-small-order-identity` | `BAD_KEY` | `OK` | **accepts** | rejects | rejects |
| `key-mixed-order-valid-equation` | `BAD_KEY` | `OK` | **accepts** | rejects | rejects |
| `key-noncanonical-identity` | `BAD_KEY` | `OK` | **accepts** | rejects | rejects |
| `key-negative-zero` | `BAD_KEY` | `OK` | **accepts** | rejects | rejects |
| `sig-s-not-reduced` | `BAD_SIG` | `BAD_SIG` | rejects | n/a | rejects |
| `sig-r-mixed-order` | `BAD_SIG` | `BAD_SIG` | rejects | n/a | **accepts** |
| `sig-r-identity` | `BAD_SIG` | `OK` | **accepts** | n/a | **accepts** |
| `sig-r-noncanonical` | `BAD_SIG` | `BAD_SIG` | rejects | n/a | rejects |

Two things follow.

1. Neither library alone gives the Frame/1 answer on every row. A conforming
   verifier adds the key checks of §8.2 to OpenSSL, or the `R` checks of §8.3
   to a cofactored library. The reference implementation does the first; the
   Python implementation does all of it in its own arithmetic.
2. `sig-r-mixed-order` is a signature that OpenSSL rejects and
   `verifyBytesStrict` accepts. That is a property of the two libraries, not of
   Frame, and it is why §8.3 states the equation instead of naming a library.
   It may also be of interest to anyone running Pillar verifiers on mixed
   stacks.

## What was not found

- No way to forge a packet under an honest, well-formed key.
- No way to alter a signed packet's frames, gloss, `seq` or `prev` undetected.
- The fault precedence of 0.1.0 was consistent with its vectors and is kept.

## Limits of this audit

It covers the implementation and the specification text. It is not a formal
proof, and the second implementation was written by the same editor as the
first. An independent implementation reproducing `vectors.json` is the next
check worth having.
