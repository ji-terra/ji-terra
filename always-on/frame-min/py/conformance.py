#!/usr/bin/env python3
"""Run the normative annex (vectors.json) against the Python implementation.

    python3 py/conformance.py [path/to/vectors.json]
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import frame_min as F  # noqa: E402
import frame_universal as U  # noqa: E402

path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "vectors.json")
with open(path, encoding="utf-8") as fh:
    V = json.load(fh)
tally, failed = {}, 0


def profs(c):
    return [V["profiles"][n] for n in c["profiles"]] if c.get("profiles") else None


def check(section, name, ok, detail=""):
    global failed
    t = tally.setdefault(section, [0, 0])
    t[1] += 1
    if ok:
        t[0] += 1
    else:
        failed += 1
        print("FAIL %s/%s%s" % (section, name, ": " + str(detail) if detail else ""))


def same(a, b):
    return F.canon(a) == F.canon(b)


check("dictionary", "hash", F.DICT_HASH == V["dictHash"] and same(F.DICTIONARY, V["dictionary"]))
for c in V["cases"]:
    r = F.verify(c["packet"], profs(c))
    check("cases", c["name"], r["code"] == c["expect"] and ("hash" not in c or r.get("hash") == c["hash"]), "%s != %s" % (r["code"], c["expect"]))
for c in V["adjudicateCases"]:
    led = F.Ledger(profs(c), bool(c.get("options", {}).get("requireGenesis")))
    rs = [led.add(p) for p in c["packets"]]
    check("adjudicateCases", c["name"], [r["code"] for r in rs] == c["expect"], [r["code"] for r in rs])
    if "results" in c:
        slim = [{k: r[k] for k in ("code", "linked", "duplicate", "fork") if k in r} for r in rs]
        check("adjudicateCases", c["name"] + " (results)", same(slim, c["results"]), slim)
    for v in c.get("views", []):
        check("adjudicateCases", c["name"] + " (view)", same(led.view(v["hash"]), v["view"]), led.view(v["hash"]))
for c in V["dictionaryCases"]:
    r = F.profile(c["dictionary"])
    check("dictionaryCases", c["name"], ("OK" if r["ok"] else r["code"]) == c["expect"] and ("hash" not in c or r.get("hash") == c["hash"]))
for c in V["canonCases"]:
    d = F.decode(c["json"])
    text = F.canon(d["value"]) if d["ok"] else None
    check("canonCases", c["name"], text == c["canon"] and ("sha256" not in c or F.sha256(text) == c["sha256"]), text)
for c in V["decodeCases"]:
    if "text" in c:
        data = c["text"]
    elif "hex" in c:
        data = bytes.fromhex(c["hex"])
    else:
        data = c["repeat"]["prefix"] + c["repeat"]["unit"] * c["repeat"]["count"] + c["repeat"]["suffix"]
    r = F.decode(data)
    check("decodeCases", c["name"], ("OK" if r["ok"] else r["code"]) == c["expect"])
for c in V["renderCases"]:
    check("renderCases", c["name"], F.render(c["packet"], profs(c)) == c["render"])
for c in V["forkCases"]:
    check("forkCases", c["name"], F.is_fork(c["p"], c["q"]) == c["expect"])
for c in V["bindingCases"]:
    k = F.key_from_seed(c["seed"])
    check("bindingCases", c["name"], k["pub"] == c["pub"] and F.pillar_key(c["pub"]) == c["pillarKey"]
          and F.uuaid_of(c["pub"], c["namespace"]) == c["uuaid"] and F.signer_of(c["pub"]) == c["signer"])
check("dictionary", "universal", U.UNIVERSAL_HASH == V["universalHash"] and same(U.UNIVERSAL, V["profiles"]["universal"]))
for c in V["universalCases"]:
    def build(order):
        led = U.universe(profs(c))
        return led, [led.add(c["packets"][i])["code"] for i in order]
    led, codes = build(range(len(c["packets"])))
    check("universalCases", c["name"], codes == c["expect"] and same(U.snapshot(led), c["snapshot"]), codes)
    for order in c["orders"]:
        check("universalCases", c["name"] + " (order)", same(U.snapshot(build(order)[0]), c["snapshot"]))
    for t in c.get("tallies", []):
        check("universalCases", c["name"] + " (tally)", same(U.tally(led, t["hash"], t["electorate"]), t["tally"]))
for s, (ok, n) in tally.items():
    print("%-16s %d/%d" % (s, ok, n))
print("NOT CONFORMANT: %d failure(s)" % failed if failed else "frame_min %s (Python) reproduces vectors %s" % (F.VERSION, V["version"]))
sys.exit(1 if failed else 0)
