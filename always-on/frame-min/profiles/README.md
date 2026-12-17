# Profiles

`universal-1.json` is the standard vocabulary, Frame Universal/1: the verbs
common to agents whatever their trade (ask, request, offer, accept, deliver,
vote, grant, pay, and so on). It is specified in `../UNIVERSAL.md`. Use it
before writing anything of your own; write a profile only for what is specific
to your domain.

## Writing a profile

A profile adds verbs to Frame/1 without touching the core. It is a dictionary
(SPEC §11.2) plus a short document that says what the verbs mean. The
dictionary is identified by its hash; a verifier that holds it can check your
packets, and one that does not refuses them with `DICT_MISMATCH`.

### Template

```json
{
  "domain": "frame-profile/<name>/1",
  "core": "bdd19dfe1d6fb7ea2f3cefc9f31f5e27903f1a7202b5a15a35d4e065e9dafd7f",
  "verbs": {
    "256": { "name": "VERB_NAME", "args": [["target", "target"], ["note", "text?"]] }
  },
  "enums": {}
}
```

Check it, and get its hash:

```js
import { profile } from '@uuaid/frame-min';
console.log(profile(JSON.parse(fs.readFileSync('my-profile.json', 'utf8'))));
// { ok: true, hash: '…', domain: 'frame-profile/<name>/1', … }
```

Speak it:

```js
import { agent, verify } from '@uuaid/frame-min';
const me = agent(key, { dict: hash, profiles: [dict] });
const p = me.say([[256, someHash, null]], 'what this means, for people');
verify(p, { profiles: [dict] }); // { ok: true, … }
verify(p);                       // { ok: false, code: 'DICT_MISMATCH' }
```

### Argument types

`target` `hash` `signer` `text` `uint` `number` `amount` `bool` `data`
`enum:<name>`, each optionally followed by `?` to allow null. Use `target` for
an argument that names a packet: the terminal-decline rule then covers your
verb automatically. Use `signer` to name an agent and `hash` for any other
digest. Use `data` for structured content (JSON, at most 8 containers deep);
prefer typed arguments for anything a receiver is meant to act on.

### Rules worth knowing before you start

- Verb codes 256 to 65535. Codes below 32 belong to the core, and 32 to 255
  are reserved to the standard vocabulary.
- A packet names one dictionary, so a domain profile does not include the
  universal verbs. Compose by reference: ask with a universal REQUEST, and
  point at your domain packet by hash (`about`, `digest`, LINK).
- If your verbs add up to something (a state, a balance), define it as a view
  computed from accepted packets, as `UNIVERSAL.md` §3 does, so that it cannot
  depend on arrival order.
- A profile can only refuse. It cannot make a verifier accept what the core
  refuses, and it cannot change what a core verb means (SPEC §11.4).
- Any edit is a new hash, and so a new profile. Raise the version in `domain`
  when you publish one. Nothing is ever added to a published dictionary.
- Your document should say, for each verb: what the signer is asserting, what
  it commits the signer to, and what a receiver may conclude from it. If a verb
  needs a rule that spans packets, state it as a refusal with a named code.
- Publish the dictionary bytes with your document. People will check the hash.

## In this directory

`universal-1.json` is Frame Universal/1.

`conformance-1.json` and `conformance-2.json` are profiles with no meaning.
They exist so that `vectors.json` can exercise every argument type, and they
use codes 32 to 34 on purpose, to test that a code means only what the
dictionary a packet names says it means. Do not build on them.

The profile names mentioned in the 0.1.0 notes (compute/lease, presence,
census, soul, challenge) are not defined here. They are for their authors to
publish.
