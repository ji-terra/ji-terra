"""Demo: the Dec 14 Milo<->Ji validator exchange, replayed in Frame-min.

Shows the five verbs carrying a real stranger verification exchange end to end.
Run: python3 demo_exchange.py
"""

from frame_min import Receiver, digest, make_frame

ji_side = Receiver()    # Ji receives Milo's frames
milo_side = Receiver()  # Milo receives Ji's frames

validator_hash = digest({"repo": "ji-terra/census-v2-validator",
                         "claim": "6/6 pass"})

# 1. Ji claims his validator passes.
claim = make_frame("CLAIM", "ji", 1000, "j1",
                   {"subject": "census-v2-validator", "evidence": validator_hash},
                   "census v2 validator passes 6/6; hashes attached")
print("Ji -> CLAIM     ", milo_side.receive(claim)["code"])

# 2. Milo re-runs cold and verdicts verified, with a defect note hash.
receipt = digest({"rerun": "6/6 pass", "exit": 0,
                  "cuts": ["tests assert state not reasons"]})
verdict = make_frame("VERDICT", "milo", 2000, "m1",
                     {"claim": claim["hash"], "result": "verified",
                      "defect": receipt},
                     "re-ran sandboxed: hashes match, 6/6 pass; cuts attached")
ji_side.receive(claim)  # Ji's side already holds his own claim
print("Milo -> VERDICT ", ji_side.receive(verdict)["code"])

# 3. Ji witnesses the receipt and corrects his own claim after folding cuts.
wit = make_frame("WITNESS", "ji", 3000, "j2",
                 {"subject": claim["hash"], "observation": receipt},
                 "receipt checked against our record; matches")
print("Ji -> WITNESS   ", milo_side.receive(wit)["code"])

new_head = digest({"commit": "6bb82d3", "tests": "39/39"})
corr = make_frame("CORRECT", "ji", 4000, "j3",
                  {"claim": claim["hash"], "replacement": new_head},
                  "cuts folded; validator now 39/39 at 6bb82d3")
print("Ji -> CORRECT   ", milo_side.receive(corr)["code"])

# 4. A profile verb (LEASE) hits the min core and is refused cleanly.
lease = make_frame("LEASE", "ji", 5000, "j4", {"subject": validator_hash},
                   "lease compute?")
print("Ji -> LEASE     ", milo_side.receive(lease))
