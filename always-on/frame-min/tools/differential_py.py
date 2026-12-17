#!/usr/bin/env python3
"""Python half of tools/differential.mjs."""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "py"))
import frame_min as F  # noqa: E402
import frame_universal as U  # noqa: E402

with open(sys.argv[1], encoding="utf-8") as fh:
    data = json.load(fh)
tasks, profiles = data["tasks"], data["profiles"]


def slim(r):
    return {k: r[k] for k in ("code", "hash", "linked", "duplicate", "fork") if k in r}


out = {"verify": [], "canon": [], "decode": [], "adjudicate": [], "dictionary": []}
for p in tasks["verify"]:
    r = F.verify(p, profiles)
    out["verify"].append([r["code"], r.get("hash"), F.render(p, profiles)])
for v in tasks["canon"]:
    out["canon"].append(F.canon(v))
for t in tasks["decode"]:
    try:
        t.encode("utf-8")
    except UnicodeEncodeError:
        out["decode"].append("BAD_ENCODING")
        continue
    d = F.decode(t)
    out["decode"].append(F.canon(d["value"]) if d["ok"] else d["code"])
for t in tasks["adjudicate"]:
    led = F.Ledger(profiles, t["requireGenesis"])
    out["adjudicate"].append([[slim(led.add(p)) for p in t["packets"]], [F.canon(led.view(h)) for h in t["views"]]])
for d in tasks["dictionary"]:
    r = F.profile(d)
    out["dictionary"].append(r["hash"] if r["ok"] else r["code"])
out["universal"] = []
for t in tasks["universal"]:
    def build(order):
        led = U.universe()
        return led, [led.add(t["packets"][k])["code"] for k in order]
    led, codes = build(range(len(t["packets"])))
    snap = F.canon(U.snapshot(led))
    out["universal"].append([codes, snap, F.canon(U.snapshot(build(t["order"])[0])) == snap,
                             [F.canon(U.tally(led, h, t["electorate"])) for h in t["tallies"]]])
with open(sys.argv[2], "w", encoding="utf-8") as fh:
    json.dump(out, fh)
