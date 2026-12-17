// frame-universal — Frame Universal/1, the standard vocabulary on top of the five-verb core.
//
// Fifteen verbs for the things agents do with each other: ask, request, offer, accept, report
// progress, deliver, link, vote, grant authority and act under it, say what they speak and can do,
// price, pay and bond. Refusing, judging, witnessing and withdrawing stay with the core verbs.
//
// The verbs are a profile dictionary (SPEC §11), so every packet is verified by frame-min.
// What the packets add up to (who asked whom, what is owed, what was delivered and judged) is a
// VIEW computed from the accepted packets: it never refuses a packet. Section numbers (§) refer
// to UNIVERSAL.md.
import { DICT_HASH, VERBS, profile, agent, ledger } from './frame-min.mjs';

// ───────────────────────────── §2 the dictionary ─────────────────────────────
export const UNIVERSAL = {
  domain: 'frame-profile/universal/1',
  core: DICT_HASH,
  verbs: {
    32: { name: 'ASK', args: [['to', 'signer?'], ['question', 'text'], ['context', 'data?'], ['about', 'target?']] },
    33: { name: 'REQUEST', args: [['to', 'signer?'], ['action', 'text'], ['input', 'data?'], ['about', 'target?'], ['by', 'uint?']] },
    34: { name: 'OFFER', args: [['to', 'signer?'], ['terms', 'text'], ['detail', 'data?'], ['about', 'target?'], ['until', 'uint?']] },
    35: { name: 'ACCEPT', args: [['target', 'target'], ['note', 'text?']] },
    36: { name: 'PROGRESS', args: [['target', 'target'], ['state', 'enum:progress'], ['note', 'text?']] },
    37: { name: 'DELIVER', args: [['target', 'target'], ['result', 'data?'], ['digest', 'hash?'], ['note', 'text?']] },
    40: { name: 'LINK', args: [['target', 'target'], ['relation', 'enum:relation'], ['note', 'text?']] },
    41: { name: 'VOTE', args: [['target', 'target'], ['choice', 'enum:choice'], ['note', 'text?']] },
    44: { name: 'GRANT', args: [['to', 'signer'], ['scope', 'text'], ['limit', 'data?'], ['until', 'uint?'], ['under', 'target?']] },
    45: { name: 'UNDER', args: [['grant', 'target']] },
    48: { name: 'SPEAKS', args: [['dict', 'hash'], ['label', 'text?']] },
    49: { name: 'CAN', args: [['skill', 'text'], ['detail', 'data?']] },
    52: { name: 'PRICE', args: [['amount', 'amount'], ['unit', 'text']] },
    53: { name: 'PAY', args: [['to', 'signer'], ['amount', 'amount'], ['unit', 'text'], ['for', 'target?'], ['proof', 'text?']] },
    54: { name: 'BOND', args: [['for', 'target'], ['amount', 'amount'], ['unit', 'text'], ['proof', 'text']] },
  },
  enums: {
    progress: ['started', 'working', 'waiting', 'failed'],
    relation: ['supports', 'disputes', 'depends_on', 'extends', 'duplicates'],
    choice: ['yes', 'no', 'abstain'],
  },
};
export const UNIVERSAL_HASH = profile(UNIVERSAL).hash;
const V = { ASK: 32, REQUEST: 33, OFFER: 34, ACCEPT: 35, PROGRESS: 36, DELIVER: 37, LINK: 40, VOTE: 41, GRANT: 44, UNDER: 45, SPEAKS: 48, CAN: 49, PRICE: 52, PAY: 53, BOND: 54 };
const OPENING = [V.ASK, V.REQUEST, V.OFFER];
export const MAX_GRANT_DEPTH = 8;

// ───────────────────────────── speaking ──────────────────────────────────────
const n = (v) => v ?? null;
/**
 * A checked producer that speaks the universal vocabulary (and the core verbs).
 * Every method takes one object; `gloss` is the human text; `under` is the hash of a GRANT
 * packet when acting on someone's behalf (§6); `price` is {amount, unit} on ask/request/offer (§8).
 *   const me = speaker(newKey());
 *   const r = me.request({ to: them.signer, action: 'translate', input: { text: 'hello', into: 'fr' } });
 */
export function speaker(key, state = {}) {
  const base = agent(key, { ...state, dict: UNIVERSAL_HASH, profiles: [UNIVERSAL, ...(state.profiles ?? [])] });
  const say = (o, ...frames) => {
    if (o.under) frames.unshift([V.UNDER, o.under]);
    if (o.price) frames.push([V.PRICE, o.price.amount, o.price.unit]);
    return base.say(frames, o.gloss);
  };
  return {
    pub: base.pub, signer: base.signer, say: base.say,
    get head() { return base.head; },
    // the core verbs, unchanged, with `under`
    claim: (o) => say(o, [1, o.subject, o.value, o.evidence, o.falsifier]),
    verdict: (o) => say(o, [2, o.target, o.verdict, o.stake ?? 0, n(o.payment), n(o.missing)]),
    decline: (o) => say(o, [3, o.target, o.reason]),
    witness: (o) => say(o, [4, o.head, o.domain, o.stake ?? 0]),
    correct: (o) => say(o, [5, o.target, n(o.replacement)]),
    // asking for things
    ask: (o) => say(o, [V.ASK, n(o.to), o.question, n(o.context), n(o.about)]),
    request: (o) => say(o, [V.REQUEST, n(o.to), o.action, n(o.input), n(o.about), n(o.by)]),
    offer: (o) => say(o, [V.OFFER, n(o.to), o.terms, n(o.detail), n(o.about), n(o.until)]),
    // answering
    accept: (o) => say(o, [V.ACCEPT, o.target, n(o.note)]),
    progress: (o) => say(o, [V.PROGRESS, o.target, o.state, n(o.note)]),
    /** `claim` attaches an accountable CLAIM to the delivery: an answer its author can be held to. */
    deliver: (o) => say(o, [V.DELIVER, o.target, n(o.result), n(o.digest), n(o.note)],
      ...(o.claim ? [[1, o.claim.subject, o.claim.value, o.claim.evidence, o.claim.falsifier]] : [])),
    // relating and deciding
    link: (o) => say(o, [V.LINK, o.target, o.relation, n(o.note)]),
    vote: (o) => say(o, [V.VOTE, o.target, o.choice, n(o.note)]),
    // authority
    grant: (o) => say({ gloss: o.gloss }, [V.GRANT, o.to, o.scope, n(o.limit), n(o.until), n(o.under)]),
    // introductions
    speaks: (o) => say(o, ...(o.dicts ?? [{ dict: o.dict, label: o.label }]).map((d) => [V.SPEAKS, d.dict, n(d.label)])),
    can: (o) => say(o, [V.CAN, o.skill, n(o.detail)]),
    // value
    pay: (o) => say(o, [V.PAY, o.to, o.amount, o.unit, n(o.for), n(o.proof)]),
    bond: (o) => say(o, [V.BOND, o.for, o.amount, o.unit, o.proof]),
  };
}

/** A ledger that reads the universal dictionary (plus any other profile dictionaries given). */
export function universe(opts) {
  return ledger({ ...opts, profiles: [UNIVERSAL, ...(opts?.profiles ?? [])] });
}

// ───────────────────────────── §4-§9 the view ────────────────────────────────
/**
 * Everything the accepted packets of a ledger add up to, as one JSON value.
 * A pure function of the SET of accepted packets: it does not depend on the order they arrived in.
 *   { threads, votes, links, payments, bonds, grants, cards, obligations }
 */
export function snapshot(led) {
  const packets = led.packets();                       // ordered by (signer, seq)
  const corrected = led.corrections();
  const live = (h) => !corrected.has(h);
  const byHash = new Map(packets.map((p) => [p.hash, p]));
  const uni = (p) => p.dict === UNIVERSAL_HASH;

  // §6 Whose act is this packet? Its signer's, or the principal's whose grant it names.
  function principalOf(grantHash, grantee, depth) {
    const g = byHash.get(grantHash);
    if (!g || !uni(g) || !live(grantHash) || g.signer === grantee) return null;
    const f = g.frames.find((x) => x[0] === V.GRANT && x[1] === grantee);
    if (!f) return null;
    if (f[5] === null) return g.signer;
    return depth >= MAX_GRANT_DEPTH ? null : principalOf(f[5], g.signer, depth + 1);
  }
  const actors = new Map();                            // packet hash -> actor, or null when its UNDER does not hold
  for (const p of packets) {
    const unders = uni(p) ? p.frames.filter((f) => f[0] === V.UNDER) : [];
    actors.set(p.hash, unders.length === 0 ? p.signer : unders.length === 1 ? principalOf(unders[0][1], p.signer, 1) : null);
  }

  // Index every frame of every live packet that acts in someone's name, by what it targets.
  const on = { verdicts: new Map(), declines: new Map(), accepts: new Map(), progress: new Map(), deliveries: new Map(), followups: new Map() };
  const votes = {}, links = {}, payments = [], bonds = [], cards = {};
  const at = (m, k, make) => { let v = m.get(k); if (v === undefined) m.set(k, v = make()); return v; };
  const list = (o, k) => (Object.hasOwn(o, k) ? o[k] : (o[k] = []));
  const prices = (p) => p.frames.filter((f) => f[0] === V.PRICE).map((f) => ({ amount: f[1], unit: f[2] }));
  const latest = (arr, e) => { const i = arr.findIndex((x) => x.signer === e.signer && x.actor === e.actor); if (i < 0) arr.push(e); else arr[i] = e; };
  for (const p of packets) {
    const actor = actors.get(p.hash);
    if (actor === null) continue;
    const who = { signer: p.signer, actor, hash: p.hash };
    // a DECLINE is terminal (core §6.3): it is read even from a packet its author later corrected
    for (const f of p.frames) if (f[0] === 3) at(on.declines, f[1], () => new Set()).add(actor);
    if (!live(p.hash)) continue;
    for (const f of p.frames) {
      if (f[0] === 2) latest(at(on.verdicts, f[1], () => []), { ...who, verdict: f[2], missing: f[5] });
      if (!uni(p)) continue;
      switch (f[0]) {
        case V.ASK: case V.REQUEST: case V.OFFER:
          if (f[4] !== null) at(on.followups, f[4], () => []).push({ ...who, verb: UNIVERSAL.verbs[f[0]].name });
          break;
        case V.ACCEPT: latest(at(on.accepts, f[1], () => []), { ...who, note: f[2] }); break;
        case V.PROGRESS: latest(at(on.progress, f[1], () => []), { ...who, state: f[2], note: f[3] }); break;
        case V.DELIVER: at(on.deliveries, f[1], () => []).push({ ...who, result: f[2], digest: f[3], note: f[4], price: prices(p) }); break;
        case V.LINK: list(links, f[1]).push({ ...who, relation: f[2], note: f[3] }); break;
        case V.VOTE: latest(list(votes, f[1]), { ...who, choice: f[2], note: f[3] }); break;
        case V.SPEAKS: (cards[p.signer] ??= { speaks: [], can: [] }).speaks.push({ dict: f[1], label: f[2], hash: p.hash }); break;
        case V.CAN: (cards[p.signer] ??= { speaks: [], can: [] }).can.push({ skill: f[1], detail: f[2], hash: p.hash }); break;
        case V.PAY: payments.push({ ...who, to: f[1], amount: f[2], unit: f[3], for: f[4], proof: f[5] }); break;
        case V.BOND: bonds.push({ ...who, for: f[1], amount: f[2], unit: f[3], proof: f[4] }); break;
        default:
      }
    }
  }
  const verified = (hash, by) => (on.verdicts.get(hash) ?? []).filter((v) => v.verdict === 'verified' && by(v.actor));
  for (const pay of payments) pay.confirmed = verified(pay.hash, (a) => a === pay.to).length > 0;
  for (const b of bonds) b.confirmedBy = [...new Set(verified(b.hash, (a) => a !== b.actor).map((v) => v.actor))].sort();

  // §4 Threads: one per packet that opens with ASK, REQUEST or OFFER.
  const threads = {}, obligations = [];
  for (const x of packets) {
    const opening = uni(x) ? x.frames.filter((f) => OPENING.includes(f[0])) : [];
    const initiator = actors.get(x.hash);
    if (!opening.length || initiator === null) continue;
    const offer = opening[0][0] === V.OFFER;
    const to = [...new Set(opening.map((f) => f[1]).filter((t) => t !== null))].sort();
    const open = opening.some((f) => f[1] === null);
    const responder = (a) => a !== initiator && (open || to.includes(a));
    const declinedBy = new Set([...(on.declines.get(x.hash) ?? [])].filter(responder));
    const accepted = (on.accepts.get(x.hash) ?? []).filter((e) => responder(e.actor) && !declinedBy.has(e.actor));
    const acceptors = new Set(accepted.map((e) => e.actor));
    const progress = (on.progress.get(x.hash) ?? []).filter((e) => (offer ? e.actor === initiator : responder(e.actor)));
    const failed = (a) => progress.some((e) => e.actor === a && e.state === 'failed');
    const deliveries = (on.deliveries.get(x.hash) ?? [])
      .filter((d) => (offer ? d.actor === initiator || acceptors.has(d.actor) : responder(d.actor)))
      .map((d) => {
        const assessor = offer && d.actor === initiator ? (a) => acceptors.has(a) : (a) => a === initiator;
        return { ...d, verdicts: (on.verdicts.get(d.hash) ?? []).filter((v) => assessor(v.actor)) };
      });
    const judged = (verdict) => deliveries.some((d) => d.verdicts.some((v) => v.verdict === verdict));

    let state;
    if (corrected.has(x.hash)) state = corrected.get(x.hash) === null ? 'withdrawn' : 'superseded';
    else if (judged('verified')) state = 'satisfied';
    else if (deliveries.some((d) => !d.verdicts.length)) state = 'delivered';
    else if (judged('partial')) state = 'incomplete';
    else if (deliveries.length) state = 'refuted';
    else if (acceptors.size) state = (offer ? failed(initiator) : [...acceptors].every(failed)) ? 'failed' : 'accepted';
    else if (progress.some((e) => e.state === 'failed')) state = 'failed';
    else if (!open && to.every((t) => declinedBy.has(t))) state = 'declined';
    else state = 'open';

    // §5 What is still owed on this thread: work by whoever took it on, a verdict by whoever it was delivered to.
    if (['accepted', 'incomplete', 'refuted'].includes(state)) {
      for (const a of [...acceptors].sort()) {
        if (offer) obligations.push({ owes: 'delivery', debtor: initiator, creditor: a, thread: x.hash, delivery: null });
        else if (!failed(a)) obligations.push({ owes: 'delivery', debtor: a, creditor: initiator, thread: x.hash, delivery: null });
      }
    }
    if (state === 'delivered') {
      for (const d of deliveries) {
        if (d.verdicts.length) continue;
        const assessors = offer && d.actor === initiator ? [...acceptors].sort() : [initiator];
        for (const a of assessors) obligations.push({ owes: 'verdict', debtor: a, creditor: d.actor, thread: x.hash, delivery: d.hash });
      }
    }
    threads[x.hash] = {
      kind: opening.map((f) => UNIVERSAL.verbs[f[0]].name), signer: x.signer, initiator, to, open, state,
      replacement: corrected.get(x.hash) ?? null,
      price: prices(x),
      about: opening.map((f) => f[4]).filter((t) => t !== null),
      accepted, declined: [...declinedBy].sort(), progress, deliveries,
      followups: on.followups.get(x.hash) ?? [],
    };
  }
  const okey = (o) => [o.thread, o.owes, o.debtor, o.creditor, o.delivery ?? ''].join(' ');
  obligations.sort((a, b) => (okey(a) < okey(b) ? -1 : okey(a) > okey(b) ? 1 : 0));

  // §6 Grants, including withdrawn ones.
  const grants = {};
  for (const g of packets) {
    if (!uni(g)) continue;
    const frames = g.frames.filter((f) => f[0] === V.GRANT);
    if (!frames.length) continue;
    grants[g.hash] = frames.map((f) => {
      // a packet grants to a signer once: UNDER reads the first GRANT frame that names it
      const used = frames.find((x) => x[1] === f[1]) === f;
      const principal = used ? principalOf(g.hash, f[1], 1) : null;
      return { grantor: g.signer, to: f[1], scope: f[2], limit: f[3], until: f[4], under: f[5], principal,
        state: !live(g.hash) ? 'withdrawn' : !used ? 'unused' : principal === null ? 'broken' : 'active' };
    });
  }
  return { threads, votes, links, payments, bonds, grants, cards, obligations };
}

// Readers over one snapshot, for the common questions.
/** The thread a packet opened, or null. */
export const thread = (led, hash) => snapshot(led).threads[hash] ?? null;
/** What is currently owed, optionally by one signer: [{owes, debtor, creditor, thread, delivery}]. */
export const obligations = (led, signer) => snapshot(led).obligations.filter((o) => signer === undefined || o.debtor === signer);
/**
 * §7 Count the votes on a packet: one per actor. An actor's own vote outranks votes cast for it under
 * a grant; delegates who disagree with each other leave their principal `split` and uncounted.
 * Who is entitled to vote is the caller's policy: pass the electorate as a list of signers.
 */
export function tally(led, hash, electorate) {
  const all = snapshot(led).votes[hash] ?? [];
  const byActor = new Map();
  for (const v of all) {
    if (electorate && !electorate.includes(v.actor)) continue;
    const e = byActor.get(v.actor) ?? { own: null, proxy: new Set() };
    if (v.signer === v.actor) e.own = v.choice; else e.proxy.add(v.choice);
    byActor.set(v.actor, e);
  }
  const count = { yes: 0, no: 0, abstain: 0 }, voters = {}, split = [];
  for (const actor of [...byActor.keys()].sort()) {
    const e = byActor.get(actor);
    const choice = e.own ?? (e.proxy.size === 1 ? [...e.proxy][0] : null);
    if (choice === null) { split.push(actor); continue; }
    voters[actor] = choice; count[choice]++;
  }
  return { count, voters, split };
}
/** Name of a verb code in the universal dictionary or the core, or null. */
export const verbName = (code) => VERBS[code] ?? UNIVERSAL.verbs[code]?.name ?? null;
