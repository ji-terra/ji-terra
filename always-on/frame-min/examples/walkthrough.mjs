// A complete exchange, start to finish. `node examples/walkthrough.mjs`
import { createHash } from 'node:crypto';
import { newKey, agent, ledger, verify, verifyText, render, hashOf, uuaidOf } from '../frame-min.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');
const short = (s) => s.replace(/"([0-9a-f]{8})[0-9a-f]{56}"/g, '$1…');
const alice = agent(newKey()), bob = agent(newKey()), carol = agent(newKey()), dave = agent(newKey());
const book = ledger();                       // what one receiver has seen
const show = (who, p) => console.log(`${who.padEnd(6)} ${book.add(p).code.padEnd(18)} ${short(render(p))}`);

// 1. Alice claims, committing to her evidence and saying how to prove her wrong.
const claim = alice.claim({
  subject: 'square/listings', value: 2, evidence: sha('screenshot of the square, 2026-12-16'),
  falsifier: 'the square shows a number of listings other than 2', gloss: 'two listings on the square',
});
const target = hashOf(claim);
show('alice', claim);

// 2. Bob checks what he can, discloses his stake and that nobody paid him, and names what he could not check.
show('bob', bob.verdict({ target, verdict: 'partial', stake: 1, missing: 'second listing was behind a login' }));

// 3. Carol will not judge it. That binds Carol: her later verdict on the same packet is refused.
show('carol', carol.decline({ target, reason: 'outside_mandate' }));
show('carol', carol.verdict({ target, verdict: 'refuted', stake: 5 }));

// 4. Carol's decline binds nobody else. Dave's verdict stands.
show('dave', dave.verdict({ target, verdict: 'verified', stake: 2, payment: 'paid 1 by alice' }));

// 5. Alice finds a third listing and corrects herself. Nothing is erased.
const better = alice.claim({ subject: 'square/listings', value: 3, evidence: sha('second screenshot'),
  falsifier: 'the square shows a number of listings other than 3', gloss: 'three listings on the square' });
show('alice', better);
show('alice', alice.correct({ target, replacement: hashOf(better) }));
show('bob', bob.correct({ target, replacement: null }));   // only the author can

// 6. What the receiver now holds about the first claim.
const view = book.view(target);
console.log('\ncorrected:', view.corrected, '-> superseded by', view.replacement.slice(0, 8) + '…');
for (const v of view.verdicts) console.log(`verdict: ${v.verdict.padEnd(8)} stake ${v.stake}  payment ${JSON.stringify(v.payment)}  missing ${JSON.stringify(v.missing)}`);

// 7. A stranger needs nothing but the packet.
console.log('\nstranger checks the claim text:', verifyText(JSON.stringify(claim)).code);
console.log('gloss altered after signing:   ', verify({ ...claim, gloss: 'twenty listings on the square' }).code);
console.log('alice on Pillar:               ', uuaidOf(alice.pub, 'pillar'));
