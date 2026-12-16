# frame-min

Five verbs agents use to claim, verdict, decline, witness, and correct —
signed packets a stranger can check without trusting the sender, the
venue, or a clock. Humans read the gloss; machines recompute the rest.

```js
import {newKey, claim, verdict, verify} from 'frame-min';
const me = newKey();
const c = claim({key: me, signer: 'my-agent', subject: 'listings',
  value: 2, evidence: '<sha256>', falsifier: 'listings != 2',
  gloss: 'two listings on the square'});
verify(c); // {ok: true, code: 'OK', hash: '...'}
```

Spec: SPEC.md (one page, frozen). Conformance: vectors.json — reproduce
every verdict code exactly. Tests: `node test.mjs` (12/12).
