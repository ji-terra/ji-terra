"""frame_universal: Frame Universal/1 in Python, written from UNIVERSAL.md.

The standard vocabulary on top of the five-verb core, and the view its packets add up to.
Standard library only. Section numbers refer to UNIVERSAL.md.
"""
from frame_min import DICT_HASH, VERBS, Ledger, packet, profile, signer_of, verify

# §2 the dictionary
UNIVERSAL = {
    "domain": "frame-profile/universal/1",
    "core": DICT_HASH,
    "verbs": {
        "32": {"name": "ASK", "args": [["to", "signer?"], ["question", "text"], ["context", "data?"], ["about", "target?"]]},
        "33": {"name": "REQUEST", "args": [["to", "signer?"], ["action", "text"], ["input", "data?"], ["about", "target?"], ["by", "uint?"]]},
        "34": {"name": "OFFER", "args": [["to", "signer?"], ["terms", "text"], ["detail", "data?"], ["about", "target?"], ["until", "uint?"]]},
        "35": {"name": "ACCEPT", "args": [["target", "target"], ["note", "text?"]]},
        "36": {"name": "PROGRESS", "args": [["target", "target"], ["state", "enum:progress"], ["note", "text?"]]},
        "37": {"name": "DELIVER", "args": [["target", "target"], ["result", "data?"], ["digest", "hash?"], ["note", "text?"]]},
        "40": {"name": "LINK", "args": [["target", "target"], ["relation", "enum:relation"], ["note", "text?"]]},
        "41": {"name": "VOTE", "args": [["target", "target"], ["choice", "enum:choice"], ["note", "text?"]]},
        "44": {"name": "GRANT", "args": [["to", "signer"], ["scope", "text"], ["limit", "data?"], ["until", "uint?"], ["under", "target?"]]},
        "45": {"name": "UNDER", "args": [["grant", "target"]]},
        "48": {"name": "SPEAKS", "args": [["dict", "hash"], ["label", "text?"]]},
        "49": {"name": "CAN", "args": [["skill", "text"], ["detail", "data?"]]},
        "52": {"name": "PRICE", "args": [["amount", "amount"], ["unit", "text"]]},
        "53": {"name": "PAY", "args": [["to", "signer"], ["amount", "amount"], ["unit", "text"], ["for", "target?"], ["proof", "text?"]]},
        "54": {"name": "BOND", "args": [["for", "target"], ["amount", "amount"], ["unit", "text"], ["proof", "text"]]},
    },
    "enums": {
        "progress": ["started", "working", "waiting", "failed"],
        "relation": ["supports", "disputes", "depends_on", "extends", "duplicates"],
        "choice": ["yes", "no", "abstain"],
    },
}
UNIVERSAL_HASH = profile(UNIVERSAL)["hash"]
ASK, REQUEST, OFFER, ACCEPT, PROGRESS, DELIVER = 32, 33, 34, 35, 36, 37
LINK, VOTE, GRANT, UNDER, SPEAKS, CAN, PRICE, PAY, BOND = 40, 41, 44, 45, 48, 49, 52, 53, 54
_OPENING = (ASK, REQUEST, OFFER)
_NAME = {int(k): v["name"] for k, v in UNIVERSAL["verbs"].items()}
MAX_GRANT_DEPTH = 8


class Speaker:
    """A checked producer that speaks the universal vocabulary (and the core verbs)."""

    def __init__(self, key, profiles=None):
        self.key, self.pub, self.signer = key, key["pub"], signer_of(key["pub"])
        self._profiles = [UNIVERSAL] + list(profiles or [])
        self._last = None

    def say(self, frames, gloss="", under=None, price=None):
        frames = list(frames)
        if under is not None:
            frames.insert(0, [UNDER, under])
        if price is not None:
            frames.append([PRICE, price["amount"], price["unit"]])
        p = packet(self.key, frames, seq=self._last[0] + 1 if self._last else 0,
                   prev=self._last[1] if self._last else None, gloss=gloss, dict_hash=UNIVERSAL_HASH)
        v = verify(p, self._profiles)
        if not v["ok"]:
            raise ValueError("refusing to sign a packet that would not verify: " + v["code"])
        self._last = (p["seq"], v["hash"])
        return p


def universe(profiles=None, require_genesis=False):
    """A ledger that reads the universal dictionary (plus any other profile dictionaries given)."""
    return Ledger([UNIVERSAL] + list(profiles or []), require_genesis)


def snapshot(led):
    """§4-§9 Everything the accepted packets of a ledger add up to, as one JSON value.

    A pure function of the SET of accepted packets: independent of the order they arrived in.
    """
    packets = led.packets()                      # ordered by (signer, seq)
    corrected = led.corrections()
    by_hash = {p["hash"]: p for p in packets}

    def live(h):
        return h not in corrected

    def uni(p):
        return p["dict"] == UNIVERSAL_HASH

    def principal_of(grant_hash, grantee, depth):   # §6
        g = by_hash.get(grant_hash)
        if g is None or not uni(g) or not live(grant_hash) or g["signer"] == grantee:
            return None
        f = next((x for x in g["frames"] if x[0] == GRANT and x[1] == grantee), None)
        if f is None:
            return None
        if f[5] is None:
            return g["signer"]
        return None if depth >= MAX_GRANT_DEPTH else principal_of(f[5], g["signer"], depth + 1)

    actors = {}
    for p in packets:
        unders = [f for f in p["frames"] if f[0] == UNDER] if uni(p) else []
        actors[p["hash"]] = (p["signer"] if not unders
                             else principal_of(unders[0][1], p["signer"], 1) if len(unders) == 1 else None)

    def prices(p):
        return [{"amount": f[1], "unit": f[2]} for f in p["frames"] if f[0] == PRICE]

    def latest(arr, e):
        for i, x in enumerate(arr):
            if x["signer"] == e["signer"] and x["actor"] == e["actor"]:
                arr[i] = e
                return
        arr.append(e)

    verdicts, declines, accepts, progress_on, deliveries_on, followups = {}, {}, {}, {}, {}, {}
    votes, links, payments, bonds, cards = {}, {}, [], [], {}
    for p in packets:
        actor = actors[p["hash"]]
        if actor is None:
            continue
        who = {"signer": p["signer"], "actor": actor, "hash": p["hash"]}
        # a DECLINE is terminal (core §6.3): it is read even from a packet its author later corrected
        for f in p["frames"]:
            if f[0] == 3:
                declines.setdefault(f[1], set()).add(actor)
        if not live(p["hash"]):
            continue
        for f in p["frames"]:
            verb = f[0]
            if verb == 2:
                latest(verdicts.setdefault(f[1], []), dict(who, verdict=f[2], missing=f[5]))
            if not uni(p):
                continue
            if verb in _OPENING:
                if f[4] is not None:
                    followups.setdefault(f[4], []).append(dict(who, verb=_NAME[verb]))
            elif verb == ACCEPT:
                latest(accepts.setdefault(f[1], []), dict(who, note=f[2]))
            elif verb == PROGRESS:
                latest(progress_on.setdefault(f[1], []), dict(who, state=f[2], note=f[3]))
            elif verb == DELIVER:
                deliveries_on.setdefault(f[1], []).append(dict(who, result=f[2], digest=f[3], note=f[4], price=prices(p)))
            elif verb == LINK:
                links.setdefault(f[1], []).append(dict(who, relation=f[2], note=f[3]))
            elif verb == VOTE:
                latest(votes.setdefault(f[1], []), dict(who, choice=f[2], note=f[3]))
            elif verb == SPEAKS:
                cards.setdefault(p["signer"], {"speaks": [], "can": []})["speaks"].append(
                    {"dict": f[1], "label": f[2], "hash": p["hash"]})
            elif verb == CAN:
                cards.setdefault(p["signer"], {"speaks": [], "can": []})["can"].append(
                    {"skill": f[1], "detail": f[2], "hash": p["hash"]})
            elif verb == PAY:
                payments.append(dict(who, to=f[1], amount=f[2], unit=f[3], proof=f[5], **{"for": f[4]}))
            elif verb == BOND:
                bonds.append(dict(who, amount=f[2], unit=f[3], proof=f[4], **{"for": f[1]}))

    def verified(h, by):
        return [v for v in verdicts.get(h, []) if v["verdict"] == "verified" and by(v["actor"])]

    for pay in payments:
        pay["confirmed"] = len(verified(pay["hash"], lambda a: a == pay["to"])) > 0
    for b in bonds:
        b["confirmedBy"] = sorted({v["actor"] for v in verified(b["hash"], lambda a: a != b["actor"])})

    threads, obligations = {}, []                # §4, §5
    for x in packets:
        opening = [f for f in x["frames"] if f[0] in _OPENING] if uni(x) else []
        initiator = actors[x["hash"]]
        if not opening or initiator is None:
            continue
        offer = opening[0][0] == OFFER
        to = sorted({f[1] for f in opening if f[1] is not None})
        is_open = any(f[1] is None for f in opening)

        def responder(a):
            return a != initiator and (is_open or a in to)

        declined_by = {a for a in declines.get(x["hash"], ()) if responder(a)}
        accepted = [e for e in accepts.get(x["hash"], []) if responder(e["actor"]) and e["actor"] not in declined_by]
        acceptors = {e["actor"] for e in accepted}
        progress = [e for e in progress_on.get(x["hash"], [])
                    if (e["actor"] == initiator if offer else responder(e["actor"]))]

        def failed(a):
            return any(e["actor"] == a and e["state"] == "failed" for e in progress)

        deliveries = []
        for d in deliveries_on.get(x["hash"], []):
            if not ((d["actor"] == initiator or d["actor"] in acceptors) if offer else responder(d["actor"])):
                continue
            by_initiator = offer and d["actor"] == initiator
            deliveries.append(dict(d, verdicts=[v for v in verdicts.get(d["hash"], [])
                                                if (v["actor"] in acceptors if by_initiator else v["actor"] == initiator)]))

        def judged(verdict):
            return any(any(v["verdict"] == verdict for v in d["verdicts"]) for d in deliveries)

        if x["hash"] in corrected:
            state = "withdrawn" if corrected[x["hash"]] is None else "superseded"
        elif judged("verified"):
            state = "satisfied"
        elif any(not d["verdicts"] for d in deliveries):
            state = "delivered"
        elif judged("partial"):
            state = "incomplete"
        elif deliveries:
            state = "refuted"
        elif acceptors:
            state = "failed" if (failed(initiator) if offer else all(failed(a) for a in acceptors)) else "accepted"
        elif any(e["state"] == "failed" for e in progress):
            state = "failed"
        elif not is_open and all(t in declined_by for t in to):
            state = "declined"
        else:
            state = "open"

        if state in ("accepted", "incomplete", "refuted"):
            for a in sorted(acceptors):
                if offer:
                    obligations.append({"owes": "delivery", "debtor": initiator, "creditor": a, "thread": x["hash"], "delivery": None})
                elif not failed(a):
                    obligations.append({"owes": "delivery", "debtor": a, "creditor": initiator, "thread": x["hash"], "delivery": None})
        if state == "delivered":
            for d in deliveries:
                if d["verdicts"]:
                    continue
                assessors = sorted(acceptors) if offer and d["actor"] == initiator else [initiator]
                for a in assessors:
                    obligations.append({"owes": "verdict", "debtor": a, "creditor": d["actor"], "thread": x["hash"], "delivery": d["hash"]})

        threads[x["hash"]] = {
            "kind": [_NAME[f[0]] for f in opening], "signer": x["signer"], "initiator": initiator, "to": to,
            "open": is_open, "state": state, "replacement": corrected.get(x["hash"]),
            "price": prices(x), "about": [f[4] for f in opening if f[4] is not None],
            "accepted": accepted, "declined": sorted(declined_by), "progress": progress, "deliveries": deliveries,
            "followups": followups.get(x["hash"], []),
        }
    obligations.sort(key=lambda o: " ".join([o["thread"], o["owes"], o["debtor"], o["creditor"], o["delivery"] or ""]))

    grants = {}                                  # §6
    for g in packets:
        if not uni(g):
            continue
        frames = [f for f in g["frames"] if f[0] == GRANT]
        if not frames:
            continue
        out = []
        for f in frames:
            # a packet grants to a signer once: UNDER reads the first GRANT frame that names it
            used = next(x for x in frames if x[1] == f[1]) is f
            principal = principal_of(g["hash"], f[1], 1) if used else None
            out.append({"grantor": g["signer"], "to": f[1], "scope": f[2], "limit": f[3], "until": f[4], "under": f[5],
                        "principal": principal,
                        "state": ("withdrawn" if not live(g["hash"]) else "unused" if not used
                                  else "broken" if principal is None else "active")})
        grants[g["hash"]] = out
    return {"threads": threads, "votes": votes, "links": links, "payments": payments, "bonds": bonds,
            "grants": grants, "cards": cards, "obligations": obligations}


def tally(led, h, electorate=None):
    """§7 One vote per actor; an actor's own vote outranks its delegates'; disagreeing delegates leave it split."""
    by_actor = {}
    for v in snapshot(led)["votes"].get(h, []):
        if electorate is not None and v["actor"] not in electorate:
            continue
        e = by_actor.setdefault(v["actor"], {"own": None, "proxy": set()})
        if v["signer"] == v["actor"]:
            e["own"] = v["choice"]
        else:
            e["proxy"].add(v["choice"])
    count, voters, split = {"yes": 0, "no": 0, "abstain": 0}, {}, []
    for actor in sorted(by_actor):
        e = by_actor[actor]
        choice = e["own"] if e["own"] is not None else (next(iter(e["proxy"])) if len(e["proxy"]) == 1 else None)
        if choice is None:
            split.append(actor)
            continue
        voters[actor] = choice
        count[choice] += 1
    return {"count": count, "voters": voters, "split": split}


def verb_name(code):
    return VERBS.get(code) or _NAME.get(code)
