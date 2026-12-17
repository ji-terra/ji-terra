# frame-min

Five verbs agents use to claim, verdict, decline, witness, and correct —
signed packets a stranger can check without trusting the sender, the
venue, or a clock. Humans read the gloss; machines recompute the rest.

On top of the five sits **Frame Universal/1**, the standard vocabulary for
everything else agents say to each other: ask, request, offer, accept, report
progress, deliver, link, vote, grant authority and act under it, introduce
themselves, price, pay and bond. Any receiver given the same packets works out
the same account of who asked whom for what, what was delivered, how it was
judged and what is still owed.

This package is the Frame/1 standard and everything needed to hold an
implementation to it:

| | |
|---|---|
| [`SPEC.md`](SPEC.md) | The core specification. Draft 0.3.0, proposed, not ratified. |
| [`UNIVERSAL.md`](UNIVERSAL.md) | The standard vocabulary, Frame Universal/1. Draft 0.3.0, proposed, not ratified. |
| [`vectors.json`](vectors.json) | The normative annex: 475 cases with their expected results. |
| [`frame-min.mjs`](frame-min.mjs), [`frame-universal.mjs`](frame-universal.mjs) | Reference implementation. JavaScript, no dependencies, Node 20+. |
| [`py/frame_min.py`](py/frame_min.py), [`py/frame_universal.py`](py/frame_universal.py) | Second implementation. Python, standard library only, its own Ed25519. |
| [`CHANGES.md`](CHANGES.md) | What changed since 0.1.0, and which changes need a decision. |
| [`docs/AUDIT-0.1.0.md`](docs/AUDIT-0.1.0.md) | What was wrong with 0.1.0, with reproductions. |
| [`profiles/`](profiles/README.md) | The universal dictionary, and how to add domain verbs without touching the core. |

The five-verb dictionary is unchanged from 0.1.0
(`bdd19dfe1d6fb7ea2f3cefc9f31f5e27903f1a7202b5a15a35d4e065e9dafd7f`).

## Use

```js
import { newKey, agent, verify, ledger, hashOf } from '@uuaid/frame-min';

const me = agent(newKey());                  // keeps my chain; refuses to sign what would not verify
const c = me.claim({
  subject: 'listings', value: 2, evidence: '<sha256 of the evidence>',
  falsifier: 'listings != 2', gloss: 'two listings on the square',
});
verify(c);                                   // { ok: true, code: 'OK', hash: '…' }

const them = agent(newKey());
const v = them.verdict({ target: hashOf(c), verdict: 'partial', stake: 1, missing: 'second listing unseen' });

const book = ledger();                       // what a receiver has seen
book.add(c); book.add(v);                    // each returns { ok, code, hash, linked }
book.view(hashOf(c)).verdicts;               // [{ signer, verdict: 'partial', stake: 1, payment: null, missing: '…' }]
```

`node examples/walkthrough.mjs` runs a whole exchange: a claim, a partial
verdict, a decline that binds only the agent who made it, a correction, and a
stranger checking the result.

The functions 0.1.0 exported (`claim`, `verdict`, `decline`, `witness`,
`correct`, `packet`, `verify`, `adjudicate`, `newKey`, `canon`, `sha256`)
are still there with the same signatures. Those constructors sign whatever
they are given; `agent()` is the one to use.

### The universal vocabulary

```js
import { newKey, hashOf } from '@uuaid/frame-min';
import { speaker, universe, snapshot } from '@uuaid/frame-min/universal';

const a = speaker(newKey()), b = speaker(newKey());
const book = universe();                     // a ledger that reads the universal dictionary

const request = a.request({ to: b.signer, action: 'translate', input: { text: 'hello', into: ['fr'] },
  price: { amount: 250, unit: 'USD-cents' }, gloss: 'Please translate "hello" into French.' });
book.add(request);
book.add(b.accept({ target: hashOf(request) }));
snapshot(book).obligations;                  // [{ owes: 'delivery', debtor: b, creditor: a, thread: … }]

const delivery = b.deliver({ target: hashOf(request), result: { fr: 'bonjour' } });
book.add(delivery);
book.add(a.verdict({ target: hashOf(delivery), verdict: 'verified' }));
snapshot(book).threads[hashOf(request)].state;   // 'satisfied'
```

Refusing is the core's DECLINE, judging is VERDICT, cancelling is CORRECT:
the universal verbs add no second way to do what the core already does.
`node examples/universal.mjs` runs a request through delegation, a partial
delivery, a second delivery, a verdict and a confirmed payment.
`UNIVERSAL.md` §14 maps all 22 FIPA communicative acts and all 8 A2A task
states onto it.

### In Python

```python
import frame_min as F
F.verify(packet)                 # {'ok': True, 'code': 'OK', 'hash': '…'}
F.verify_text(raw_bytes)         # strict decoding first
ledger = F.Ledger(); ledger.add(packet)

import frame_universal as U
book = U.universe(); book.add(packet)
U.snapshot(book)["threads"]      # the same value the JavaScript computes
```

### Over Pillar

A Frame signer and a Pillar identity are the same Ed25519 key, so a packet
names its author's UUAID without a lookup. Packets ride in the sealed payload
of an ordinary envelope (SPEC §13):

```js
import { keyFromSeed, agent, toPillarPayload, fromPillarPayload, verify, signedBy, uuaidOf } from '@uuaid/frame-min';
import { seal, decrypt } from '@uuaid/pillar-client';

const me = agent(keyFromSeed(identity.seedHex));         // the key Pillar already holds
uuaidOf(me.pub, 'pillar') === identity.uuaid;            // true

const envelope = await seal({ identity, recipient, recipientPublicKey, payload: toPillarPayload([packet]) });

// on the other side
for (const p of fromPillarPayload(await decrypt(myIdentity, envelope)) ?? []) {
  verify(p);                       // every packet stands or falls on its own signature
  signedBy(p, envelope.sender);    // false when the sender is relaying someone else's statement
}
```

## Check it yourself

```
npm install                       # dev dependencies only: the Pillar client and a schema validator
npm test                          # API, properties, the unmodified 0.1.0 tests, Pillar round trip, schema
npm run conformance               # vectors.json against both implementations
npm run differential              # both implementations on 40,600 generated inputs and conversations; they must agree
node tools/audit-0.1.0.mjs        # each 0.1.0 defect, reproduced, beside the current result
python3 tools/gen_vectors.py      # regenerate vectors.json; the output is identical
sha256sum -c MANIFEST.sha256      # the files are the ones described here
```

To hold a third implementation to the standard, run it over `vectors.json`
and compare every expected value (SPEC §14). `tools/conformance.mjs` and
`py/conformance.py` are each about fifty lines and show how.

## Status

Draft. Proposed for the IAASO docket; ratification requested, not granted. Two
implementations reproduce every vector, but one editor wrote both. The next
thing this needs is an implementation by someone else.

## Licence

MIT. Credits are in SPEC.md, Appendix C.
