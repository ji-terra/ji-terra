# Changes

## 0.3.0 (2026-12-16)

The core dictionary and its hash are unchanged. The five verbs, the packet,
the canonical form, the signature rules and every result code are as in 0.2.0.
All 0.1.0 vectors and the unmodified 0.1.0 test file still pass.

### Added

| | |
|---|---|
| Frame Universal/1 | The standard vocabulary, `UNIVERSAL.md`. Fifteen verbs as a profile dictionary (`profiles/universal-1.json`, hash `3b887bdd215338d976f62231f1e3eb2c57942f0bd74946fcce09d7a11d8fa20b`): ASK, REQUEST, OFFER, ACCEPT, PROGRESS, DELIVER, LINK, VOTE, GRANT, UNDER, SPEAKS, CAN, PRICE, PAY, BOND. |
| The view | `snapshot(ledger)`: threads and their states, obligations, grants, votes, links, payments, bonds and cards, as a pure function of the accepted packets. It never refuses a packet. |
| Implementations | `frame-universal.mjs` (`@uuaid/frame-min/universal`) and `py/frame_universal.py`. |
| Argument types | `signer`, `bool` and `data` for profile verbs (SPEC §11.3). Frame data (§3.5) is JSON of at most 8 containers deep whose strings are Frame text. |
| Ledger | `packets()` and `corrections()`: the accepted set, which profile views are computed from. |
| Attachments | SPEC §13.8, `digestOf`, `attachmentFor`, and a third argument to `toPillarPayload`: bytes named by a digest travel beside the packets and are matched by digest. |
| Conformance | Class "Universal". `universalCases` (66 conversations, each with its expected snapshot, checked in several arrival orders), 48 new packet cases, 4 new dictionary cases. |
| Reserved codes | Verb codes 32 to 255 are reserved to the standard vocabulary; domain profiles should start at 256 (SPEC §11.6). |

### Behaviour changes

Each is a decision for the maintainers: accept it, or strike it and regenerate
the vectors.

| # | Change | Why | Vector |
|---|---|---|---|
| 1 | U+0009 (tab) is allowed in Frame text. 0.2.0 refused it. | Structured data and code travel in packets now, and tab is ordinary in both. It is the only relaxation in this revision; no packet 0.2.0 accepted is refused. | `gloss-tab`, `gloss-vertical-tab` |
| 2 | Verdicts and witnesses in a ledger view are listed by signer, then `seq`, then frame. 0.2.0 listed them in arrival order. | A view that depends on arrival order is not the same for two receivers. With this, every report is a function of the accepted set. | the `views` of `adjudicateCases` |
| 3 | A profile dictionary using `signer`, `bool` or `data` is `BAD_DICTIONARY` to a 0.2.0 verifier. | New types. The refusal is the safe outcome: the two revisions cannot read such a packet differently. | `type-*` |
| 4 | SPEC §6.3 now says a decline may be shown as conversation state. It still MUST NOT be scored, aggregated or held against anyone. | A language in which "no" cannot be displayed is not usable for requests. | `declined-*` |

### Decisions in Universal/1 worth a second look

- **Withdrawing a grant removes everything done under it**, for every reader,
  including acts that came before the withdrawal (`UNIVERSAL.md` §6.3, §12).
  There is no clock to say what "before" means across signers. The cost is
  that delegated acts are repudiable by the principal.
- **Scope, limit and expiry of a grant are shown, not evaluated.** So are
  deadlines and offer expiry. The view is the same whenever it is computed.
- **A decline stands even if its packet is corrected**, following the core.
- **Only the party a delivery was made for moves a thread** by judging it.
  Other verdicts remain ordinary core verdicts.
- **Amounts are JSON numbers with a free-text unit.** No currency list, no
  decimal type; the document recommends integer minor units.
- **The names presence, census, soul, compute/lease and challenge are not
  defined.** They were announced in 0.1.0 and are left to their authors.
- Universal/1 was not drawn from Full Frame (the 41-verb corpus), which the
  editor has not seen. Where names overlap, the maintainers decide.

## 0.2.0 (2026-12-16)

The core dictionary and its hash are unchanged
(`bdd19dfe1d6fb7ea2f3cefc9f31f5e27903f1a7202b5a15a35d4e065e9dafd7f`). All
sixteen vectors published with 0.1.0 are carried through byte for byte and
still produce the same codes, and the 0.1.0 test file passes unmodified
(`tests/legacy-0.1.0.test.mjs`).

Every packet the 0.1.0 library produced from well-typed input still verifies
with the same hash, with the exceptions listed under "Behaviour changes" below.
Each of those is a decision for the maintainers: accept it, or strike it and
regenerate the vectors.

### Defects fixed

Each was reproduced against 0.1.0 before it was fixed; `docs/AUDIT-0.1.0.md`
has the reproductions.

| # | Defect in 0.1.0 | Fix | Vectors |
|---|---|---|---|
| 1 | A packet under a small-order Ed25519 key verified with a fixed signature for any content: anyone could speak as that signer. | Keys must be canonical, in the prime-order subgroup, and not the identity (`BAD_KEY`, §8.2). | `key-small-order-*`, `key-mixed-order-valid-equation`, `key-noncanonical-*`, `key-negative-zero`, `key-off-curve` |
| 2 | One key could be spelled many ways (`pub` in uppercase, or with anything appended), giving one key unlimited signer identities and letting it fork its chain without detection. | `pub` has exactly one spelling (`SIGNER_UNBOUND`, §8.1). | `pub-uppercase`, `pub-trailing-garbage`, `pub-raw-32-bytes`, `pub-x25519-oid` |
| 3 | A one-element array was accepted where a hash was required. A verdict whose target was `["<hash>"]` verified and slipped past the terminal-decline rule. | Every field is checked by type (§7.1). | `claim-evidence-array`, `verdict-target-array` |
| 4 | A DECLINE from any key refused every later verdict on its target from every signer. One free key could end verification of any claim, and the outcome depended on the order the venue delivered signers. | A decline binds only its signer (§9.2). | `decline-is-scoped-to-its-signer`, `interleaving-1`, `interleaving-2` |
| 5 | A CLAIM whose subject text happened to equal a declined hash was refused `AFTER_DECLINE`. | Only targets are compared (§9.2). | `decline-does-not-touch-claim-subjects` |
| 6 | Signatures could be respelled (uppercase, trailing characters) without invalidating them. | `sig` has exactly one spelling; `S` must be reduced; `R` must be canonical and not the identity (§8.3). | `sig-uppercase`, `sig-trailing-garbage`, `sig-s-not-reduced`, `sig-r-*` |
| 7 | `payment`, and `missing` on a non-partial verdict, accepted any JSON, of any depth. | Typed (`BAD_PAYMENT`, `BAD_MISSING`). | `verdict-payment-*`, `verdict-missing-*` |
| 8 | `seq` accepted integers too large to be exact. | `seq` is at most 2^53 − 1. | `seq-2pow53`, `seq-max` |
| 9 | Text fields accepted unpaired surrogates (which have no UTF-8 encoding) and control and bidirectional-override characters (which make displayed text differ from signed text). | Frame text (§3.3). | `gloss-*`, `claim-subject-control`, `claim-value-lone-surrogate` |
| 10 | No size limit. | Body at most 65536 bytes (`TOO_LARGE`). | `size-*` |
| 11 | "Canonical JSON (sorted keys)" left number formatting, string escaping and key order to each implementation. | RFC 8785, stated (§4.1). | `canonCases`, `claim-value-number-*` |
| 12 | Text with duplicate member names was read differently by different parsers. | Strict decoding (`BAD_ENCODING`, §12). | `decodeCases` |
| 13 | The 0.1.0 signer could sign bytes that were not JSON (`[1,"s",1,,]`) when given missing arguments. | The wire form is normalized before signing; `agent()` refuses to sign what would not verify. | `tests/frame.test.mjs` |

### Behaviour changes that can affect packets 0.1.0 would have produced

1. **Decline scope** (defect 4). A third party's DECLINE no longer blocks
   anyone else. This is the one change of meaning in this revision.
2. **Text hygiene** (defect 9). A gloss, subject, falsifier, missing, domain or
   replacement containing a tab, a carriage return, another control character
   or a bidirectional control is refused. Line feed is allowed.
3. **Structured `payment`** (defect 7). `payment` is null, a non-negative
   number, or non-empty text. An object or array is refused.
4. **Size** (defect 10). Packets whose canonical body exceeds 65536 bytes are
   refused.
5. **Continuity bookkeeping.** In 0.1.0 a packet that broke continuity became
   the signer's new chain head. Now a packet that does not link never moves
   the head (§9.3), a packet that links moves it even if its frames are
   refused, and a packet already settled returns its first result when
   delivered again instead of `CONTINUITY_BREAK` (§9.4).
6. **Which fault is reported.** When several frames of one packet break
   adjudication rules, the first is reported (0.1.0 reported the last), and the
   frames of a refused packet take no effect (0.1.0 applied a DECLINE even
   when its packet was refused).

### Added

- **Profiles** (§11): a machine-readable dictionary format, so that a verifier
  can check profile verbs it has never seen code for, and refuses those it has
  no dictionary for. `profiles/conformance-1.json` exercises it.
- **Pillar binding** (§13): the key and UUAID mapping, the sealed-payload
  shape, and the rules that keep sender, signer and receipts apart. Tested
  against `@uuaid/pillar-client` 0.4.1.
- **Canonical rendering** (§10.2) of a packet's frames, to show beside the gloss.
- **Fork proofs** (§9.5) and the **interleaving independence** property (§9.6).
- **A second implementation**, `py/frame_min.py`: standard library only, own
  Ed25519 arithmetic.
- **Vectors**: 356 cases in eight sections (was 16 in two).
- `tools/differential.mjs`: both implementations on generated inputs.
- New API: `agent()`, `ledger()`, `profile()`, `registry()`, `render()`,
  `decode()`, `verifyText()`, `hashOf()`, `isFork()`, `isStrictKey()`,
  `keyFromSeed()`, `uuaidOf()`, `signedBy()`, `toPillarPayload()`,
  `fromPillarPayload()`. Everything exported by 0.1.0 is still exported with
  the same signature.

### New result codes

`BAD_PAYMENT`, `BAD_MISSING`, `BAD_ARGS`, `TOO_LARGE`, `BAD_KEY`,
`BAD_DICTIONARY`, `BAD_ENCODING`. No 0.1.0 code changed meaning.

### Open questions for the maintainers

1. Accept or strike each of the six behaviour changes above.
2. Should a non-partial verdict be required to carry `missing: null`? This
   revision tolerates text there, as 0.1.0 did.
3. `replacement` in CORRECT is free text with a recommended form (the hash of
   the superseding packet). A profile could make that form mandatory.
4. Stake and payment have no unit in the core. A profile that gives them one
   is the natural next piece of work.

## 0.1.0 (2026-12-15)

The frozen five-verb core. `docs/SPEC-0.1.0.md`.
