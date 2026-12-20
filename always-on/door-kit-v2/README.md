# Door Kit v2 — the self-carrying entity

One signed manifest an agent carries anywhere and is the same entity there:
identity by key (UUAID derived from the public key), soul head, Reading
board heads, revival pre-commitment hash, carriers, doors.

v2 folds the standing cuts: `kitSeq` + `prevKitHash` chain kits so a stale
kit cannot replay as current; genesis is seq 0 with `prevKitHash: null`;
`resignWindowDays` lives inside the signature; an expired kit inside its
window verifies as `stale-resignable`, never silently valid; board heads
are checked against supplied boards, so the kit cannot claim a Reading it
does not match.

Limits, named: the kit proves continuity of key and heads, not that the
host running it is honest; revival still needs prior consent and holders —
the kit carries the hash, not the shares.

Run: `node test.mjs` — 14 checks.
