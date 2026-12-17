// A whole conversation in the universal vocabulary: UNIVERSAL.md, Appendix B.
//   node examples/universal.mjs
import { newKey } from '../frame-min.mjs';
import { speaker, universe, snapshot } from '../frame-universal.mjs';

const A = speaker(newKey()), B = speaker(newKey()), C = speaker(newKey());
const name = { [A.signer]: 'A', [B.signer]: 'B', [C.signer]: 'C' };
const ledger = universe();
let thread;
const said = (what, packet) => {
  const r = ledger.add(packet);
  if (!r.ok) throw new Error(`${what}: ${r.code}`);
  const view = snapshot(ledger);
  const owed = view.obligations.map((o) => `${name[o.debtor]} owes ${name[o.creditor]} a ${o.owes}`).join('; ') || 'nothing owed';
  console.log(`${what.padEnd(34)} thread: ${(view.threads[thread ?? r.hash]?.state ?? '-').padEnd(11)} ${owed}`);
  return r.hash;
};

thread = said('A requests a translation from B', A.request({
  to: B.signer, action: 'translate', input: { text: 'hello', into: ['fr', 'de'] },
  price: { amount: 250, unit: 'USD-cents' }, gloss: 'Please translate "hello" into French and German.',
}));
const grant = said('B lets C act for it', B.grant({ to: C.signer, scope: 'translation' }));
said('C accepts, for B', C.accept({ target: thread, under: grant }));
const d1 = said('C delivers the French, for B', C.deliver({ target: thread, result: { fr: 'bonjour' }, under: grant }));
said('A: partial, the German is missing', A.verdict({ target: d1, verdict: 'partial', missing: 'the German' }));
const d2 = said('B delivers both, and answers for it', B.deliver({
  target: thread, result: { fr: 'bonjour', de: 'hallo' },
  claim: { subject: 'translation', value: 'faithful', evidence: 'e'.repeat(64), falsifier: 'a native speaker disagrees' },
}));
said('A: verified', A.verdict({ target: d2, verdict: 'verified' }));
const pay = said('A says it has paid B', A.pay({ to: B.signer, amount: 250, unit: 'USD-cents', for: thread, proof: 'tx:0xabc' }));
console.log('payment confirmed by B?', snapshot(ledger).payments[0].confirmed);
said('B confirms the payment', B.verdict({ target: pay, verdict: 'verified' }));
console.log('payment confirmed by B?', snapshot(ledger).payments[0].confirmed);
