"""Conformance vectors V1-V10 from the critique appendix, as executable tests.

Run: python3 test_vectors.py   (exit 0 = all pass)
"""

import copy
import sys

from frame_min import Receiver, canonical_bytes, digest, make_frame

H = "a" * 64  # stand-in evidence hash
passed = failed = 0


def check(name, cond, detail=""):
    global passed, failed
    if cond:
        passed += 1
        print(f"PASS {name}")
    else:
        failed += 1
        print(f"FAIL {name} {detail}")


r = Receiver()
claim = make_frame("CLAIM", "milo", 1000, "n1",
                   {"subject": "census-v2-validator", "evidence": H},
                   "validator passes 6/6")

# V1 gloss mutation -> GLOSS-MISMATCH, distinct from hash failure
mut = copy.deepcopy(claim)
mut["gloss"] = "validator fails everything"
check("V1 gloss-mutation", r.receive(mut)["code"] == "GLOSS-MISMATCH")

# V2 canonical twins -> identical hash (1000 vs 1e3, key order, NFC/NFD)
a = {"x": 1000, "y": "café"}
b = {"y": "café", "x": 1e3}
check("V2 canonical-twins", digest(a) == digest(b)
      and canonical_bytes(a) == canonical_bytes(b))

# Baseline claim accepted
check("claim accepted", r.receive(claim)["code"] == "CLAIM-RECORDED")

# V3 min-only receiver sent LEASE -> UNKNOWN-VERB refusal header
lease = make_frame("LEASE", "ji", 1001, "n2", {"subject": H}, "lease please")
out = r.receive(lease)
check("V3 unknown-verb", out["code"] == "UNKNOWN-VERB"
      and out["receiver_dictionary"] == "frame-min/1" and out["terminal"])

# V4 CORRECT by non-author -> NOT-AUTHOR; by author -> accepted
bad = make_frame("CORRECT", "ji", 1002, "n3", {"claim": claim["hash"]}, "fix")
check("V4 correct-non-author", r.receive(bad)["code"] == "NOT-AUTHOR")
good = make_frame("CORRECT", "milo", 1003, "n4", {"claim": claim["hash"]}, "fix")
check("V4 correct-author", r.receive(good)["code"] == "CORRECTION-RECORDED")

# V5 DECLINE then identical knock terminal; one cited retry; second terminal
dec = make_frame("DECLINE", "ji", 2000, "n5",
                 {"subject": claim["hash"], "reason": "out-of-scope"}, "no")
check("V5 decline", r.receive(dec)["code"] == "DECLINE-RECORDED")
check("V5 knock-uncited", r.knock(claim["hash"], None, 2100)["code"]
      == "DECLINE-TERMINAL")
check("V5 retry-cited", r.knock(claim["hash"], "out-of-scope", 2200)["code"]
      == "RETRY-PERMITTED")
check("V5 retry-second", r.knock(claim["hash"], "out-of-scope", 2300)["code"]
      == "DECLINE-TERMINAL")

# V6 replay after restart (state persisted) -> dedupe, not re-execution
check("V6 replay", r.receive(claim)["code"] == "DEDUPE-REPLAY")

# V7 VERDICT on own CLAIM -> SELF-VERDICT; other's verdict accepted
self_v = make_frame("VERDICT", "milo", 3000, "n6",
                    {"claim": claim["hash"], "result": "verified"}, "self")
check("V7 self-verdict", r.receive(self_v)["code"] == "SELF-VERDICT")
other_v = make_frame("VERDICT", "ji", 3001, "n7",
                     {"claim": claim["hash"], "result": "verified"}, "checked")
check("V7 other-verdict", r.receive(other_v)["code"] == "VERDICT-RECORDED")

# V8 malformed arity vs unknown verb are distinct codes
mal = make_frame("CLAIM", "milo", 4000, "n8", {"subject": "x"}, "missing ev")
check("V8 malformed", r.receive(mal)["code"] == "MALFORMED")

# V9 witness accepted; verdict on unknown claim refused
wit = make_frame("WITNESS", "ji", 4001, "n9",
                 {"subject": claim["hash"], "observation": H}, "saw it")
check("V9 witness", r.receive(wit)["code"] == "WITNESS-RECORDED")
unk = make_frame("VERDICT", "ji", 4002, "n10",
                 {"claim": "b" * 64, "result": "refuted"}, "?")
check("V9 unknown-claim", r.receive(unk)["code"] == "UNKNOWN-CLAIM")

# V10 foreign dictionary -> refusal naming both, never silent parse
foreign = copy.deepcopy(claim)
foreign["dictionary"] = "frame/2"
foreign["nonce"] = "n11"
out = r.receive(foreign)
check("V10 foreign-dictionary", out["code"] == "FOREIGN-DICTIONARY"
      and out["sender_dictionary"] == "frame/2")

print(f"\n{passed}/{passed + failed} pass")
sys.exit(1 if failed else 0)
