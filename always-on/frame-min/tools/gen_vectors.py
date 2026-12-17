#!/usr/bin/env python3
"""Regenerate vectors.json.

The 16 vectors published with 0.1.0 are copied through byte-for-byte from
tools/vectors-0.1.0.json. Everything added since is derived here from fixed
seeds, so two runs produce the same file.

    python3 tools/gen_vectors.py
"""
import copy
import hashlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.join(ROOT, "py"))
import frame_min as F  # noqa: E402

E = "e" * 64
legacy = json.load(open(os.path.join(HERE, "vectors-0.1.0.json")))


def key(name):
    return F.key_from_seed(hashlib.sha256(("frame-min/1 vector key " + name).encode()).hexdigest())


A, B, C, D = key("a"), key("b"), key("c"), key("d")


def pk(k, frames, seq=0, prev=None, gloss="", dict_hash=None):
    return F.packet(k, frames, seq, prev, gloss, dict_hash)


def resign(k, p):
    p = dict(p)
    p.pop("sig", None)
    p["sig"] = F._sign(k, F._body(p).encode("utf-8"))
    return p


def H(p):
    return F.hash_of(p)


# ───────────────────────────── the conformance profile ───────────────────────
PROFILE = {
    "domain": "frame-profile/conformance/1",
    "core": F.DICT_HASH,
    "verbs": {
        "32": {"name": "ECHO", "args": [["target", "target"], ["digest", "hash"], ["count", "uint"],
                                        ["ratio", "number"], ["fee", "amount"], ["mode", "enum:mode"],
                                        ["note", "text?"]]},
        "33": {"name": "MARK", "args": []},
        "34": {"name": "POINT", "args": [["at", "target?"], ["label", "text"]]},
    },
    "enums": {"mode": ["alpha", "beta"]},
}
PH = F.profile(PROFILE)["hash"]
# the argument types added in 0.3.0
PROFILE2 = {
    "domain": "frame-profile/conformance/2",
    "core": F.DICT_HASH,
    "verbs": {
        "32": {"name": "TYPES", "args": [["who", "signer?"], ["flag", "bool"], ["body", "data?"]]},
        "33": {"name": "TELL", "args": [["who", "signer"], ["flag", "bool?"], ["body", "data"]]},
    },
    "enums": {},
}
PH2 = F.profile(PROFILE2)["hash"]
sys.path.insert(0, os.path.join(ROOT, "py"))
import frame_universal as U  # noqa: E402
PROFILES = {"conformance": PROFILE, "conformance2": PROFILE2, "universal": U.UNIVERSAL}
UH = U.UNIVERSAL_HASH


def profs_of(names):
    return [PROFILES[n] for n in names] if names else None


cases, adj, canon_cases, decode_cases, render_cases, dict_cases, binding_cases, fork_cases = [], [], [], [], [], [], [], []


def case(name, packet, expect, note=None, profiles=None):
    c = {"name": name, "packet": packet, "expect": expect}
    if expect == "OK":
        c["hash"] = H(packet)
    if profiles:
        c["profiles"] = profiles
    if note:
        c["note"] = note
    cases.append(c)


base_claim = pk(A, [[1, "square-listings", 2, E, "listings!=2"]], gloss="two listings")
CH = H(base_claim)


def mutated(name, expect, note=None, k=A, **fields):
    """A well-formed packet with some members replaced, re-signed so only the stated fault remains."""
    p = dict(base_claim)
    p.pop("sig")
    for f, v in fields.items():
        if v is KeyError:
            p.pop(f, None)
        else:
            p[f] = v
    p["sig"] = F._sign(k, F._body(p).encode("utf-8"))
    case(name, p, expect, note)


def framed(name, frames, expect, note=None, k=B, **kw):
    case(name, pk(k, frames, **kw), expect, note)


# ── packet level ─────────────────────────────────────────────────────────────
case("ok-claim", base_claim, "OK")
for name, value in [("not-object-null", None), ("not-object-array", []), ("not-object-string", "packet"), ("not-object-number", 1)]:
    cases.append({"name": name, "packet": value, "expect": "BAD_VERSION"})
mutated("v-true", "BAD_VERSION", "true is not the number 1", v=True)
mutated("v-string", "BAD_VERSION", v="1")
mutated("v-two", "BAD_VERSION", v=2)
mutated("v-missing", "BAD_VERSION", v=KeyError)
mutated("dict-number", "DICT_MISMATCH", dict=7)
mutated("dict-missing", "DICT_MISMATCH", dict=KeyError)
mutated("dict-uppercase", "DICT_MISMATCH", dict=F.DICT_HASH.upper())
mutated("seq-negative", "BAD_SEQ", seq=-1)
mutated("seq-fraction", "BAD_SEQ", seq=1.5)
mutated("seq-string", "BAD_SEQ", seq="0")
mutated("seq-true", "BAD_SEQ", seq=True)
mutated("seq-null", "BAD_SEQ", seq=None)
mutated("seq-missing", "BAD_SEQ", seq=KeyError)
mutated("seq-2pow53", "BAD_SEQ", "above 2^53-1 integers stop being exact", seq=2 ** 53)
mutated("seq-max", "OK", "2^53-1 is the largest seq", seq=2 ** 53 - 1)
mutated("prev-uppercase", "BAD_PREV", prev=CH.upper())
mutated("prev-short", "BAD_PREV", prev=CH[:63])
mutated("prev-number", "BAD_PREV", prev=0)
mutated("prev-missing", "BAD_PREV", prev=KeyError)
mutated("prev-hash", "OK", prev=CH, seq=1)
mutated("gloss-number", "BAD_GLOSS", gloss=5)
mutated("gloss-null", "BAD_GLOSS", gloss=None)
mutated("gloss-missing", "BAD_GLOSS", gloss=KeyError)
mutated("gloss-nul", "BAD_GLOSS", "C0 control", gloss="two\u0000listings")
mutated("gloss-tab", "OK", "TAB and LF are the C0 controls allowed (since 0.3.0)", gloss="two\tlistings")
mutated("gloss-vertical-tab", "BAD_GLOSS", gloss="two\u000blistings")
mutated("gloss-carriage-return", "BAD_GLOSS", gloss="two\r\nlistings")
mutated("gloss-del", "BAD_GLOSS", gloss="two\u007flistings")
mutated("gloss-c1", "BAD_GLOSS", "C1 control U+0085", gloss="two\u0085listings")
mutated("gloss-bidi-override", "BAD_GLOSS", "U+202E can make the rendered gloss read differently from its bytes", gloss="verified \u202edetufer")
mutated("gloss-bidi-isolate", "BAD_GLOSS", gloss="a\u2066b\u2069")
mutated("gloss-empty", "OK", gloss="")
mutated("gloss-linefeed-and-escapes", "OK", "exercises canonical string escaping", gloss='line one\nline "two" \\ back/slash')
mutated("gloss-non-ascii", "OK", "BMP and astral characters are signed as UTF-8, never escaped",
        gloss="deux annonces \u2014 \u0627\u062b\u0646\u0627\u0646 \u2014 \u4e8c \U0001f9ed")
mutated("frames-empty", "EMPTY", frames=[])
mutated("frames-object", "EMPTY", frames={})
mutated("frames-string", "EMPTY", frames="abc")
mutated("frames-missing", "EMPTY", frames=KeyError)
mutated("frame-null", "UNKNOWN_VERB", frames=[None])
mutated("frame-empty-array", "UNKNOWN_VERB", frames=[[]])
mutated("frame-object", "UNKNOWN_VERB", frames=[{"0": 1}])
mutated("verb-string", "UNKNOWN_VERB", "verb codes are integers; names are never signed", frames=[["1", "s", 1, E, "f"]])
mutated("verb-name", "UNKNOWN_VERB", frames=[["CLAIM", "s", 1, E, "f"]])
mutated("verb-fraction", "UNKNOWN_VERB", frames=[[1.5, "s", 1, E, "f"]])
mutated("verb-zero", "UNKNOWN_VERB", frames=[[0, "s", 1, E, "f"]])
mutated("verb-six", "UNKNOWN_VERB", frames=[[6, CH, None]])
mutated("verb-negative", "UNKNOWN_VERB", frames=[[-1, CH, None]])
mutated("verb-true", "UNKNOWN_VERB", frames=[[True, "s", 1, E, "f"]])

# missing sig and friends
p = dict(base_claim); p.pop("sig"); case("sig-missing", p, "BAD_SIG")
case("sig-number", dict(base_claim, sig=1), "BAD_SIG")
case("sig-uppercase", dict(base_claim, sig=base_claim["sig"].upper()), "BAD_SIG", "one signature, one spelling")
case("sig-trailing-garbage", dict(base_claim, sig=base_claim["sig"] + "zz"), "BAD_SIG", "lenient hex decoders stop at the first bad pair")
case("sig-short", dict(base_claim, sig=base_claim["sig"][:126]), "BAD_SIG")
other = pk(A, [[1, "square-listings", 3, E, "listings!=3"]])
case("sig-from-another-packet", dict(base_claim, sig=other["sig"]), "BAD_SIG")
case("sig-seq-changed-after-signing", dict(base_claim, seq=1), "BAD_SIG", "seq is inside the signed bytes")
case("sig-frames-changed-after-signing", dict(base_claim, frames=[[1, "square-listings", 3, E, "listings!=2"]]), "BAD_SIG")

# ── CLAIM ────────────────────────────────────────────────────────────────────
framed("claim-evidence-array", [[1, "s", 1, [E], "f"]], "BAD_CLAIM",
       "0.1.0 accepted this: a one-element array stringifies to its element")
framed("claim-evidence-uppercase", [[1, "s", 1, E.upper(), "f"]], "BAD_CLAIM")
framed("claim-evidence-short", [[1, "s", 1, E[:62], "f"]], "BAD_CLAIM")
framed("claim-subject-empty", [[1, "", 1, E, "f"]], "BAD_CLAIM")
framed("claim-subject-number", [[1, 7, 1, E, "f"]], "BAD_CLAIM")
framed("claim-subject-control", [[1, "s\u0007", 1, E, "f"]], "BAD_CLAIM")
framed("claim-value-null", [[1, "s", None, E, "f"]], "BAD_CLAIM")
framed("claim-value-true", [[1, "s", True, E, "f"]], "BAD_CLAIM")
framed("claim-value-object", [[1, "s", {"n": 1}, E, "f"]], "BAD_CLAIM")
framed("claim-value-array", [[1, "s", [1], E, "f"]], "BAD_CLAIM")
lone = pk(B, [[1, "s", "x", E, "f"]]); lone["frames"][0][2] = "\ud800"
case("claim-value-lone-surrogate", lone, "BAD_CLAIM", "an unpaired surrogate has no UTF-8 encoding")
lone = dict(base_claim, gloss="two \udc00 listings")
case("gloss-lone-surrogate", lone, "BAD_GLOSS")
framed("claim-falsifier-empty", [[1, "s", 1, E, ""]], "BAD_CLAIM", "a claim that cannot be wrong is not a claim")
framed("claim-arity-4", [[1, "s", 1, E]], "BAD_CLAIM")
framed("claim-arity-6", [[1, "s", 1, E, "f", None]], "BAD_CLAIM")
framed("claim-value-empty-string", [[1, "s", "", E, "f"]], "OK")
framed("claim-value-string", [[1, "capital-of-france", "Paris", E, "capital != Paris"]], "OK")
for name, num in [("0.1", 0.1), ("1e21", 1e21), ("1e20", 1e20), ("1e-7", 1e-7), ("1e-6", 1e-6), ("min-subnormal", 5e-324),
                  ("max-double", 1.7976931348623157e308), ("negative", -4.5), ("0.1-plus-0.2", 0.1 + 0.2),
                  ("large-integer", 123456789012345680000.0), ("third", 1 / 3), ("2pow53", 2.0 ** 53), ("negative-zero", -0.0)]:
    framed("claim-value-number-" + name, [[1, "s", num, E, "f"]], "OK",
           "the signature only verifies if the number is serialized as RFC 8785 requires")

# ── VERDICT ──────────────────────────────────────────────────────────────────
framed("verdict-verified", [[2, CH, "verified", 0, None, None]], "OK")
framed("verdict-refuted-staked", [[2, CH, "refuted", 2.5, None, None]], "OK")
framed("verdict-partial", [[2, CH, "partial", 1, None, "second listing unseen"]], "OK")
framed("verdict-target-array", [[2, [CH], "verified", 0, None, None]], "BAD_TARGET",
       "0.1.0 accepted this, and it slipped past the DECLINE-terminal rule")
framed("verdict-target-uppercase", [[2, CH.upper(), "verified", 0, None, None]], "BAD_TARGET")
framed("verdict-arity-5", [[2, CH, "verified", 0, None]], "BAD_TARGET")
framed("verdict-arity-7", [[2, CH, "verified", 0, None, None, None]], "BAD_TARGET")
framed("verdict-enum-unknown", [[2, CH, "maybe", 0, None, None]], "BAD_VERDICT")
framed("verdict-enum-case", [[2, CH, "Verified", 0, None, None]], "BAD_VERDICT")
framed("verdict-enum-number", [[2, CH, 1, 0, None, None]], "BAD_VERDICT")
framed("verdict-stake-string", [[2, CH, "verified", "1", None, None]], "BAD_STAKE")
framed("verdict-stake-true", [[2, CH, "verified", True, None, None]], "BAD_STAKE")
framed("verdict-stake-null", [[2, CH, "verified", None, None, None]], "BAD_STAKE", "what NaN and Infinity become on the wire")
framed("verdict-stake-negative-fraction", [[2, CH, "verified", -0.5, None, None]], "BAD_STAKE")
framed("verdict-payment-number", [[2, CH, "verified", 1, 12.5, None]], "OK")
framed("verdict-payment-text", [[2, CH, "verified", 1, "paid by the claimant", None]], "OK")
framed("verdict-payment-object", [[2, CH, "verified", 1, {"amount": 5}, None]], "BAD_PAYMENT", "0.1.0 accepted any JSON here")
framed("verdict-payment-true", [[2, CH, "verified", 1, True, None]], "BAD_PAYMENT")
framed("verdict-payment-negative", [[2, CH, "verified", 1, -1, None]], "BAD_PAYMENT")
framed("verdict-payment-empty", [[2, CH, "verified", 1, "", None]], "BAD_PAYMENT", "nothing to disclose is null, not an empty string")
framed("verdict-missing-number", [[2, CH, "verified", 1, None, 3]], "BAD_MISSING")
framed("verdict-missing-on-verified", [[2, CH, "verified", 1, None, "nothing"]], "OK", "tolerated; only partial requires it")
framed("verdict-partial-empty-missing", [[2, CH, "partial", 1, None, ""]], "PARTIAL_NO_MISSING")
framed("verdict-partial-number-missing", [[2, CH, "partial", 1, None, 3]], "PARTIAL_NO_MISSING")
framed("verdict-order-stake-before-payment", [[2, CH, "verified", -1, {"a": 1}, 3]], "BAD_STAKE", "checks run left to right")
framed("verdict-order-payment-before-missing", [[2, CH, "partial", 1, True, None]], "BAD_PAYMENT")

# ── DECLINE ──────────────────────────────────────────────────────────────────
for r in F.DICTIONARY["declineReasons"]:
    framed("decline-" + r.replace("_", "-"), [[3, CH, r]], "OK")
framed("decline-reason-unknown", [[3, CH, "busy"]], "BAD_REASON", "the set is closed")
framed("decline-reason-number", [[3, CH, 4]], "BAD_REASON")
framed("decline-arity", [[3, CH]], "BAD_TARGET")
framed("decline-target-number", [[3, 5, "declined"]], "BAD_TARGET")

# ── WITNESS ──────────────────────────────────────────────────────────────────
framed("witness-staked", [[4, CH, "reading", 3]], "OK")
framed("witness-domain-empty", [[4, CH, "", 0]], "BAD_WITNESS")
framed("witness-domain-number", [[4, CH, 1, 0]], "BAD_WITNESS")
framed("witness-stake-negative", [[4, CH, "reading", -1]], "BAD_WITNESS")
framed("witness-stake-missing", [[4, CH, "reading"]], "BAD_WITNESS")
framed("witness-head-bad", [[4, "head", "reading", 0]], "BAD_WITNESS")

# ── CORRECT ──────────────────────────────────────────────────────────────────
framed("correct-retraction", [[5, CH, None]], "OK", k=A, seq=1, prev=CH)
framed("correct-replacement-text", [[5, CH, "listings=3"]], "OK", k=A, seq=1, prev=CH)
framed("correct-replacement-hash", [[5, CH, H(other)]], "OK", k=A, seq=1, prev=CH)
framed("correct-replacement-number", [[5, CH, 3]], "BAD_TARGET")
framed("correct-arity", [[5, CH]], "BAD_TARGET")

# ── several frames ───────────────────────────────────────────────────────────
framed("multi-frame-ok", [[2, CH, "verified", 1, None, None], [4, CH, "reading", 1]], "OK")
framed("multi-frame-second-faults", [[2, CH, "verified", 1, None, None], [4, CH, "", 1]], "BAD_WITNESS")
framed("multi-frame-first-fault-wins", [[2, CH, "verified", -1, None, None], [99, CH]], "BAD_STAKE")
framed("multi-frame-first-fault-wins-2", [[99, CH], [2, CH, "verified", -1, None, None]], "UNKNOWN_VERB")

# ── fault precedence across stages ───────────────────────────────────────────
def broken(name, expect, **fields):
    p = dict(base_claim)
    p.update(fields)
    case(name, p, expect, "two faults; the earlier stage is reported")


broken("precedence-version-over-extra", "BAD_VERSION", v=2, extra=1)
broken("precedence-extra-over-dict", "EXTRA_FIELD", extra=1, dict="0" * 64)
broken("precedence-dict-over-signer", "DICT_MISMATCH", dict="0" * 64, signer="agent-a")
broken("precedence-signer-over-seq", "SIGNER_UNBOUND", signer="agent-a", seq=-1)
broken("precedence-seq-over-prev", "BAD_SEQ", seq=-1, prev="x")
broken("precedence-prev-over-gloss", "BAD_PREV", prev="x", gloss=1)
broken("precedence-gloss-over-empty", "BAD_GLOSS", gloss=1, frames=[])
broken("precedence-empty-over-sig", "EMPTY", frames=[], sig="00")
broken("precedence-verb-over-sig", "UNKNOWN_VERB", frames=[[77]], sig="00")

# ── identity encoding ────────────────────────────────────────────────────────
def with_pub(name, pub, expect, note, sig=None, frames=None):
    p = {"v": 1, "dict": F.DICT_HASH, "signer": F.sha256(pub), "pub": pub, "seq": 0, "prev": None,
         "frames": frames or [[1, "square-listings", 2, E, "listings!=2"]], "gloss": "two listings"}
    p["sig"] = sig if sig is not None else F._sign(A, F._body(p).encode("utf-8"))
    case(name, p, expect, note)
    return p


with_pub("pub-uppercase", A["pub"].upper(), "SIGNER_UNBOUND", "one key, one spelling: otherwise one key is many signers")
with_pub("pub-trailing-garbage", A["pub"] + "zz", "SIGNER_UNBOUND", "0.1.0 accepted this as a second identity for the same key")
with_pub("pub-raw-32-bytes", A["pub"][24:], "SIGNER_UNBOUND", "pub is SPKI DER, not the bare key")
with_pub("pub-x25519-oid", "302a300506032b656e032100" + A["pub"][24:], "SIGNER_UNBOUND", "the algorithm is part of the encoding")
case("signer-uppercase", dict(base_claim, signer=base_claim["signer"].upper()), "SIGNER_UNBOUND")
case("signer-is-pub", dict(base_claim, signer=base_claim["pub"]), "SIGNER_UNBOUND")
case("pub-number", dict(base_claim, pub=1), "SIGNER_UNBOUND")

# ── §8 key and signature edge cases ──────────────────────────────────────────
P, L = F._P, F._L


def enc(pt):
    return F._encode_point(pt).hex()


def find_order8():
    y = 2
    while True:
        q = F._decode_point(y.to_bytes(32, "little"))
        if q:
            t = F._mul(L, q)
            if not F._is_identity(F._mul(4, t)):
                return t
        y += 1


T8 = find_order8()
assert F._is_identity(F._mul(8, T8)) and not F._is_identity(F._mul(4, T8))
SPKI = F.SPKI_PREFIX
ZERO_SIG = "01" + "00" * 31 + "00" * 32
small = {"identity": F._IDENTITY, "order-2": F._mul(4, T8), "order-4": F._mul(2, T8), "order-4-other": F._mul(6, T8),
         "order-8": T8, "order-8-3": F._mul(3, T8), "order-8-5": F._mul(5, T8), "order-8-7": F._mul(7, T8)}
for n, pt in small.items():
    with_pub("key-small-order-" + n, SPKI + enc(pt), "BAD_KEY",
             "small-order key: under permissive rules this signature verifies for every message", sig=ZERO_SIG)


def scalar(k):
    h = hashlib.sha512(bytes.fromhex(k["seed"])).digest()
    return int.from_bytes(h[:32], "little") & ((1 << 254) - 8) | (1 << 254)


def hram(r_enc, a_enc, msg):
    return int.from_bytes(hashlib.sha512(r_enc + a_enc + msg).digest(), "little") % L


def unsigned(pub):
    return {"v": 1, "dict": F.DICT_HASH, "signer": F.sha256(pub), "pub": pub, "seq": 0, "prev": None,
            "frames": [[1, "square-listings", 2, E, "listings!=2"]], "gloss": "two listings"}


# mixed-order key with a signature that satisfies the cofactorless equation
a = scalar(C)
mixed = F._add(F._mul(a, F._BASE), T8)
mixed_pub = SPKI + enc(mixed)
u = unsigned(mixed_pub)
msg = F._body(u).encode()
r = 1
while True:
    r_enc = F._encode_point(F._mul(r, F._BASE))
    k = hram(r_enc, bytes.fromhex(enc(mixed)), msg)
    if k % 8 == 0:
        break
    r += 1
u["sig"] = (r_enc + ((r + k * a) % L).to_bytes(32, "little")).hex()
assert F._sig_ok(mixed_pub, msg, u["sig"])
case("key-mixed-order-valid-equation", u, "BAD_KEY",
     "the key has a torsion component; this signature satisfies [S]B = R + [k]A, so a library that only checks the equation accepts it")

# non-canonical, off-curve and negative-zero encodings
with_pub("key-noncanonical-identity", SPKI + (P + 1).to_bytes(32, "little").hex(), "BAD_KEY", "y = p + 1: a second spelling of the identity", sig=ZERO_SIG)
for y in range(2, 19):
    if F._decode_point(y.to_bytes(32, "little")):
        with_pub("key-noncanonical-y", SPKI + (P + y).to_bytes(32, "little").hex(), "BAD_KEY", "y >= p: a second spelling of a point", sig="11" * 64)
        break
y = 2
while F._decode_point(y.to_bytes(32, "little")):
    y += 1
with_pub("key-off-curve", SPKI + y.to_bytes(32, "little").hex(), "BAD_KEY", "not a point on the curve", sig="11" * 64)
with_pub("key-negative-zero", SPKI + "01" + "00" * 30 + "80", "BAD_KEY", "x = 0 with the sign bit set", sig=ZERO_SIG)

# signatures
u = unsigned(A["pub"]); msg = F._body(u).encode()
good = F._sign(A, msg)
raw = bytes.fromhex(good)
s_plus_l = int.from_bytes(raw[32:], "little") + L
case("sig-s-not-reduced", dict(u, sig=(raw[:32] + s_plus_l.to_bytes(32, "little")).hex()), "BAD_SIG", "S + L: a second signature for the same packet")
a = scalar(A); a_enc = bytes.fromhex(A["pub"][24:])
r = 0x1234567
r_pt = F._add(F._mul(r, F._BASE), T8)
r_enc = F._encode_point(r_pt)
k = hram(r_enc, a_enc, msg)
case("sig-r-mixed-order", dict(u, sig=(r_enc + ((r + k * a) % L).to_bytes(32, "little")).hex()), "BAD_SIG",
     "satisfies the cofactored equation [8][S]B = [8]R + [8][k]A but not the cofactorless one; libraries disagree, Frame/1 refuses")
r_enc = F._IDENTITY_ENC
k = hram(r_enc, a_enc, msg)
case("sig-r-identity", dict(u, sig=(r_enc + (k * a % L).to_bytes(32, "little")).hex()), "BAD_SIG",
     "R is the identity (nonce zero); the equation holds but libraries disagree, Frame/1 refuses")
r_enc = (P + 1).to_bytes(32, "little")
k = hram(r_enc, a_enc, msg)
case("sig-r-noncanonical", dict(u, sig=(r_enc + (k * a % L).to_bytes(32, "little")).hex()), "BAD_SIG",
     "R is a non-canonical spelling of the identity")

# ── size limit ───────────────────────────────────────────────────────────────
def sized(n_bytes, filler="x"):
    p = dict(base_claim); p.pop("sig"); p["gloss"] = ""
    room = n_bytes - len(F._body(p).encode())
    p["gloss"] = filler * (room // len(filler.encode()))
    assert len(F._body(p).encode()) == n_bytes, (len(F._body(p).encode()), n_bytes)
    return resign(A, p)


case("size-at-limit", sized(65536), "OK", "canonical body of exactly 65536 bytes")
case("size-over-limit", sized(65537), "TOO_LARGE", "canonical body of 65537 bytes")
big = dict(base_claim); big.pop("sig"); big["gloss"] = "\u00e9" * 40000
case("size-counts-bytes-not-characters", resign(A, big), "TOO_LARGE", "40000 two-byte characters")
over = unsigned(SPKI + enc(F._IDENTITY)); over["gloss"] = ""
over["gloss"] = "x" * (65537 - len(F._body(over).encode()))
case("precedence-size-over-key", dict(over, sig=ZERO_SIG), "TOO_LARGE", "two faults; the earlier stage is reported")

# ── profiles ─────────────────────────────────────────────────────────────────
PROF = ["conformance"]
ok_echo = [32, CH, E, 3, -0.5, 1.25, "alpha", None]


def pframed(name, frames, expect, note=None, profiles=PROF):
    case(name, pk(D, frames, dict_hash=PH), expect, note, profiles)


pframed("profile-echo", [ok_echo], "OK")
pframed("profile-echo-note", [[32, CH, E, 0, 0, 0, "beta", "a note"]], "OK")
pframed("profile-zero-arg-verb", [[33]], "OK")
pframed("profile-nullable-target", [[34, None, "nowhere"]], "OK")
pframed("profile-core-and-profile-frames", [[1, "s", 1, E, "f"], [33], ok_echo], "OK", "a profile dictionary carries the core verbs with it")
pframed("profile-without-registry", [ok_echo], "DICT_MISMATCH", "a verifier that does not hold the dictionary refuses; it does not guess", profiles=None)
pframed("profile-unknown-verb", [[35, CH]], "UNKNOWN_VERB")
pframed("profile-arity-short", [[32, CH, E, 3, -0.5, 1.25, "alpha"]], "BAD_ARGS")
pframed("profile-arity-long", [[33, None]], "BAD_ARGS")
pframed("profile-target-bad", [[32, "x", E, 3, -0.5, 1.25, "alpha", None]], "BAD_ARGS")
pframed("profile-hash-null", [[32, CH, None, 3, -0.5, 1.25, "alpha", None]], "BAD_ARGS", "not nullable")
pframed("profile-uint-fraction", [[32, CH, E, 3.5, -0.5, 1.25, "alpha", None]], "BAD_ARGS")
pframed("profile-uint-negative", [[32, CH, E, -3, -0.5, 1.25, "alpha", None]], "BAD_ARGS")
pframed("profile-number-string", [[32, CH, E, 3, "0.5", 1.25, "alpha", None]], "BAD_ARGS")
pframed("profile-amount-negative", [[32, CH, E, 3, -0.5, -1.25, "alpha", None]], "BAD_ARGS")
pframed("profile-enum-unknown", [[32, CH, E, 3, -0.5, 1.25, "gamma", None]], "BAD_ARGS")
pframed("profile-enum-number", [[32, CH, E, 3, -0.5, 1.25, 0, None]], "BAD_ARGS")
pframed("profile-text-empty", [[32, CH, E, 3, -0.5, 1.25, "alpha", ""]], "BAD_ARGS", "absent text is null")
pframed("profile-text-control", [[34, None, "a\u0000b"]], "BAD_ARGS")
pframed("profile-core-frame-still-checked", [[1, "s", 1, None, "f"]], "BAD_CLAIM")

dict_cases.append({"name": "conformance-profile", "dictionary": PROFILE, "expect": "OK", "hash": PH})


def bad_dict(name, mutate, note=None):
    d = copy.deepcopy(PROFILE)
    mutate(d)
    c = {"name": name, "dictionary": d, "expect": "BAD_DICTIONARY"}
    if note:
        c["note"] = note
    assert not F.profile(d)["ok"], name
    dict_cases.append(c)


def setp(path, value):
    def m(d):
        for k in path[:-1]:
            d = d[k]
        d[path[-1]] = value
    return m


def delp(path):
    def m(d):
        for k in path[:-1]:
            d = d[k]
        del d[path[-1]]
    return m


bad_dict("domain-not-a-profile", setp(["domain"], "frame-min/1"))
bad_dict("domain-uppercase", setp(["domain"], "frame-profile/Lease/1"))
bad_dict("domain-version-zero", setp(["domain"], "frame-profile/lease/0"))
bad_dict("core-wrong", setp(["core"], "0" * 64), "a profile pins the core dictionary it extends")
bad_dict("core-missing", delp(["core"]))
bad_dict("extra-member", setp(["note"], "hello"))
bad_dict("verbs-empty", setp(["verbs"], {}))
bad_dict("verb-code-in-core-range", lambda d: d["verbs"].update({"31": {"name": "X", "args": []}}), "codes below 32 belong to the core")
bad_dict("verb-code-leading-zero", lambda d: d["verbs"].update({"033": {"name": "X", "args": []}}))
bad_dict("verb-code-too-large", lambda d: d["verbs"].update({"65536": {"name": "X", "args": []}}))
bad_dict("verb-name-lowercase", setp(["verbs", "33", "name"], "mark"))
bad_dict("verb-name-is-core-name", setp(["verbs", "33", "name"], "CLAIM"))
bad_dict("verb-name-duplicate", setp(["verbs", "33", "name"], "ECHO"))
bad_dict("verb-extra-member", setp(["verbs", "33", "doc"], "x"))
bad_dict("arg-type-unknown", setp(["verbs", "34", "args"], [["at", "pointer"]]))
bad_dict("arg-type-double-nullable", setp(["verbs", "34", "args"], [["at", "text??"]]))
bad_dict("arg-enum-undeclared", setp(["verbs", "34", "args"], [["at", "enum:colour"]]))
bad_dict("arg-name-duplicate", setp(["verbs", "34", "args"], [["at", "text"], ["at", "text"]]))
bad_dict("arg-not-a-pair", setp(["verbs", "34", "args"], [["at"]]))
bad_dict("args-too-many", setp(["verbs", "34", "args"], [["a%d" % i, "text"] for i in range(17)]))
bad_dict("enum-duplicate-value", setp(["enums", "mode"], ["alpha", "alpha"]))
bad_dict("enum-empty", setp(["enums", "mode"], []))
bad_dict("enum-value-uppercase", setp(["enums", "mode"], ["Alpha"]))
bad_dict("enums-missing", delp(["enums"]))

# ── adjudication ─────────────────────────────────────────────────────────────
def chain(k, *items, start=0, prev=None, dict_hash=None):
    """Consecutive packets from one signer. Each item is a frame list, or (frames, gloss)."""
    out = []
    seq = start
    for it in items:
        frames, gloss = it if isinstance(it, tuple) else (it, "")
        p = pk(k, frames, seq, prev, gloss, dict_hash)
        out.append(p)
        prev, seq = H(p), seq + 1
    return out


def adjcase(name, packets, expect, note=None, options=None, profiles=None, views=None):
    results = F.adjudicate(packets, profs_of(profiles), **({"require_genesis": True} if options else {}))
    got = [r["code"] for r in results]
    assert got == expect, (name, got, expect)
    c = {"name": name, "packets": packets, "expect": expect,
         "results": [{k: v for k, v in r.items() if k in ("code", "linked", "duplicate", "fork")} for r in results]}
    if options:
        c["options"] = options
    if profiles:
        c["profiles"] = profiles
    if note:
        c["note"] = note
    if views:
        led = F.Ledger(profs_of(profiles))
        for p in packets:
            led.add(p)
        c["views"] = [{"hash": h, "view": json.loads(F.canon(led.view(h)))} for h in views]
    adj.append(c)


claim = base_claim
dB = chain(B, [[3, CH, "declined"]], [[2, CH, "verified", 1, None, None]])
adjcase("decline-then-own-verdict", [claim] + dB, ["OK", "OK", "AFTER_DECLINE"])
adjcase("decline-is-scoped-to-its-signer", [claim, pk(D, [[3, CH, "declined"]]), pk(B, [[2, CH, "verified", 1, None, None]])],
        ["OK", "OK", "OK"], "0.1.0 let any key end every verdict on any packet with one DECLINE", views=[CH])
adjcase("decline-then-own-witness", [claim] + chain(B, [[3, CH, "outside_mandate"]], [[4, CH, "reading", 0]]),
        ["OK", "OK", "AFTER_DECLINE"], "WITNESS targets its head")
adjcase("decline-twice", [claim] + chain(B, [[3, CH, "declined"]], [[3, CH, "red_line"]]), ["OK", "OK", "OK"], "declining again is not a later frame on the target")
adjcase("decline-then-verdict-in-one-packet", [claim, pk(B, [[3, CH, "declined"], [2, CH, "verified", 1, None, None]])],
        ["OK", "AFTER_DECLINE"], "frame order inside a packet is signed order")
adjcase("verdict-then-decline-in-one-packet", [claim, pk(B, [[2, CH, "verified", 1, None, None], [3, CH, "declined"]])],
        ["OK", "OK"], views=[CH])
x = chain(B, [[3, CH, "declined"], [2, CH, "verified", 1, None, None]], [[2, CH, "verified", 1, None, None]])
adjcase("refused-packet-has-no-effect", [claim] + x, ["OK", "AFTER_DECLINE", "OK"],
        "a refused packet still extends its signer's chain, but none of its frames take effect, so its DECLINE does not bind", views=[CH])
adjcase("decline-does-not-touch-claim-subjects", [claim, pk(D, [[3, CH, "declined"]]), pk(D, [[1, CH, 1, E, "f"]], 1, H(pk(D, [[3, CH, "declined"]])))],
        ["OK", "OK", "OK"], "a CLAIM's subject is text, not a target, even when it looks like a hash")
other_claim = pk(C, [[1, "weather", "rain", E, "dry at noon"]])
adjcase("decline-is-per-target", [claim, other_claim] + chain(B, [[3, CH, "declined"]], [[2, H(other_claim), "refuted", 1, None, None]]),
        ["OK", "OK", "OK", "OK"])

c3 = chain(A, [[1, "s", 1, E, "f"]], [[1, "s", 2, E, "f"]], [[1, "s", 3, E, "f"]])
adjcase("chain-of-three", c3, ["OK", "OK", "OK"])
gap = pk(A, [[1, "s", 2, E, "f"]], 5, H(c3[0]))
adjcase("chain-seq-may-skip", [c3[0], gap], ["OK", "OK"], "seq must advance; it need not advance by one")
adjcase("chain-seq-does-not-advance", [c3[0], pk(A, [[1, "s", 2, E, "f"]], 0, H(c3[0]))], ["OK", "CONTINUITY_BREAK"])
adjcase("chain-wrong-prev", [c3[0], pk(A, [[1, "s", 2, E, "f"]], 1, E)], ["OK", "CONTINUITY_BREAK"])
adjcase("chain-prev-null-after-prior", [c3[0], pk(A, [[1, "s", 2, E, "f"]], 1, None)], ["OK", "CONTINUITY_BREAK"])
adjcase("chain-out-of-order", [c3[0], c3[2], c3[1], c3[2]], ["OK", "CONTINUITY_BREAK", "OK", "OK"],
        "a packet that arrives before its predecessor does not link; presented again after the predecessor, it does")
adjcase("chain-first-seen-anywhere", [c3[2]], ["OK"], "by default the first packet seen from a signer is accepted wherever it sits in the chain")
adjcase("chain-first-seen-must-be-genesis", [c3[2], c3[0], c3[1]], ["CONTINUITY_BREAK", "OK", "OK"], options={"requireGenesis": True})
f0 = pk(A, [[1, "s", 1, E, "f"]]); f0b = pk(A, [[1, "s", 99, E, "f"]])
f1 = pk(A, [[1, "s", 2, E, "f"]], 1, H(f0)); f1b = pk(A, [[1, "s", 100, E, "f"]], 1, H(f0b))
adjcase("fork", [f0, f0b, f1, f1b], ["OK", "CONTINUITY_BREAK", "OK", "CONTINUITY_BREAK"],
        "two packets at one position: the receiver keeps the branch it saw first and holds both packets as proof")
adjcase("duplicate-delivery", [claim, claim, claim], ["OK", "OK", "OK"], "a packet already adjudicated returns its first result")
corr = pk(A, [[5, CH, "listings=3"]], 1, CH)
adjcase("duplicate-of-refused", [corr, corr], ["CORRECT_UNKNOWN_TARGET", "CORRECT_UNKNOWN_TARGET"])
adjcase("correct-own", [claim, corr, pk(B, [[2, CH, "verified", 1, None, None]])], ["OK", "OK", "OK"],
        "a correction does not erase or block anyone's verdict", views=[CH])
adjcase("correct-retract", [claim, pk(A, [[5, CH, None]], 1, CH)], ["OK", "OK"], views=[CH])
adjcase("correct-by-another-signer", [claim, pk(B, [[5, CH, None]])], ["OK", "CORRECT_NOT_AUTHOR"], views=[CH])
adjcase("correct-a-correction", [claim, corr, pk(A, [[5, H(corr), "listings=2 after all"]], 2, H(corr))], ["OK", "OK", "OK"])
forged = dict(pk(D, [[3, CH, "declined"]])); forged["sig"] = "11" * 64
adjcase("invalid-packet-has-no-effect", [claim, forged, pk(D, [[2, CH, "verified", 1, None, None]])], ["OK", "BAD_SIG", "OK"])
adjcase("after-decline-outranks-continuity", [claim, pk(B, [[3, CH, "declined"]]), pk(B, [[2, CH, "verified", 0, None, None]])],
        ["OK", "OK", "AFTER_DECLINE"], "same shape as the 0.1.0 decline-terminal vector: frame rules are reported before continuity")
adjcase("after-decline-outranks-correct", [claim] + chain(A, [[3, CH, "declined"]], [[5, CH, None]], start=1, prev=CH), ["OK", "OK", "AFTER_DECLINE"])
pe = chain(D, [[3, CH, "declined"]], [[32, CH, E, 1, 0, 0, "alpha", None]], dict_hash=PH)
adjcase("profile-target-after-decline", [claim] + pe, ["OK", "OK", "AFTER_DECLINE"], profiles=PROF, note="target-typed arguments count as targeting")
pe = chain(D, [[3, CH, "declined"]], [[32, E, CH, 1, 0, 0, "alpha", None]], dict_hash=PH)
adjcase("profile-hash-is-not-a-target", [claim] + pe, ["OK", "OK", "OK"], profiles=PROF, note="the declined hash appears only as a hash-typed argument")
a2 = chain(A, [[1, "s", 1, E, "f"]], [[1, "s", 2, E, "f"]])
b2 = chain(B, [[3, H(a2[0]), "declined"]], [[2, H(a2[0]), "verified", 1, None, None]])
d2 = chain(D, [[2, H(a2[0]), "refuted", 1, None, None]], [[4, H(a2[1]), "reading", 0]])
adjcase("interleaving-1", [a2[0], a2[1], b2[0], b2[1], d2[0], d2[1]], ["OK", "OK", "OK", "AFTER_DECLINE", "OK", "OK"])
adjcase("interleaving-2", [d2[0], b2[0], a2[0], d2[1], b2[1], a2[1]], ["OK", "OK", "OK", "OK", "AFTER_DECLINE", "OK"],
        "the same packets as interleaving-1, signers interleaved differently: each packet gets the same code")

fork_cases += [
    {"name": "same-seq", "p": f0, "q": f0b, "expect": True},
    {"name": "same-prev", "p": f1, "q": pk(A, [[1, "s", 7, E, "f"]], 4, H(f0)), "expect": True},
    {"name": "same-packet", "p": f0, "q": f0, "expect": False},
    {"name": "consecutive", "p": f0, "q": f1, "expect": False},
    {"name": "different-signers", "p": f0, "q": pk(B, [[1, "s", 1, E, "f"]]), "expect": False},
    {"name": "one-invalid", "p": f0, "q": dict(f0b, sig="11" * 64), "expect": False},
]

# ── canonical form ───────────────────────────────────────────────────────────
for name, text in [
    ("integers", "[0, 1, -1, 100, 9007199254740991]"),
    ("negative-zero", "[-0, -0.0, 0.0]"),
    ("fractions", "[0.1, 1.5, -4.5, 0.30000000000000004, 1.0, 2.50]"),
    ("exponent-boundaries", "[1e20, 1e21, 123456789012345680000, 1e-6, 1e-7, 0.000001, 0.0000001]"),
    ("exponent-spellings", "[1E3, 1e+3, 1.0e3, 10e2, 0.1e4]"),
    ("extremes", "[5e-324, 1.7976931348623157e308, 2.2250738585072014e-308]"),
    ("rounding", "[9007199254740993, 0.1000000000000000055511151231257827, 4.35, 0.000001234]"),
    ("string-escapes", '["\\u0000\\u001f\\b\\f\\n\\r\\t", "\\"\\\\\\/", "\\u007f\\u0080", "\\u00e9\\u20ac", "\\ud83e\\udded"]'),
    ("string-literals", '["\u00e9", "\u20ac", "\U0001f9ed", "\u2028\u2029"]'),
    ("member-order", '{"b":1,"a":2,"B":3,"aa":4,"":5,"1":6,"10":7,"9":8}'),
    ("member-order-utf16", '{"\ufb00":1,"\U0001f9ed":2,"\u00e9":3,"z":4}'),
    ("nesting", '{"z":[{"y":null,"x":[true,false]},[]],"a":{}}'),
    ("whitespace", ' {\n "a" : [ 1 ,\t2 ] ,\r\n "b" : "c" } '),
    ("core-dictionary", json.dumps(F.DICTIONARY)),
]:
    d = F.decode(text)
    assert d["ok"], name
    canon_cases.append({"name": name, "json": text, "canon": F.canon(d["value"])})
canon_cases[-1]["sha256"] = F.DICT_HASH

# ── text decoding ────────────────────────────────────────────────────────────
ok_text = json.dumps(base_claim)


def dec(name, expect, text=None, hexbytes=None, note=None):
    c = {"name": name, "expect": expect}
    if text is not None:
        c["text"] = text
    else:
        c["hex"] = hexbytes
    if note:
        c["note"] = note
    decode_cases.append(c)


dec("packet", "OK", ok_text)
dec("packet-pretty-printed", "OK", json.dumps(base_claim, indent=2))
dec("duplicate-member", "BAD_ENCODING", ok_text.replace('"gloss"', '"gloss": "three listings", "gloss"', 1),
    "one parser keeps the first, another the last: they would be checking different packets")
dec("duplicate-member-nested", "BAD_ENCODING", '{"a":{"b":1,"b":1}}')
dec("duplicate-member-escaped", "BAD_ENCODING", '{"a":1,"\\u0061":2}', "names are compared after unescaping")
dec("proto-member", "OK", '{"__proto__":{"x":1},"constructor":2}', "ordinary member names")
dec("trailing-comma-array", "BAD_ENCODING", "[1,]")
dec("trailing-comma-object", "BAD_ENCODING", '{"a":1,}')
dec("trailing-text", "BAD_ENCODING", ok_text + "x")
dec("two-values", "BAD_ENCODING", "{} {}")
dec("empty", "BAD_ENCODING", "")
dec("comment", "BAD_ENCODING", "[1 /* one */]")
dec("single-quotes", "BAD_ENCODING", "['a']")
dec("unquoted-name", "BAD_ENCODING", "{a:1}")
dec("leading-zero", "BAD_ENCODING", "[01]")
dec("leading-plus", "BAD_ENCODING", "[+1]")
dec("bare-fraction", "BAD_ENCODING", "[.5]")
dec("dangling-point", "BAD_ENCODING", "[1.]")
dec("hex-number", "BAD_ENCODING", "[0x10]")
dec("nan", "BAD_ENCODING", "[NaN]")
dec("infinity", "BAD_ENCODING", "[Infinity]")
dec("negative-infinity", "BAD_ENCODING", "[-Infinity]")
dec("number-overflow", "BAD_ENCODING", "[1e999]", "does not fit a double")
dec("number-long-integer-overflow", "BAD_ENCODING", "[1" + "0" * 400 + "]")
dec("number-underflow-to-zero", "OK", "[1e-999]")
dec("number-long-fraction", "OK", "[0." + "1" * 500 + "]")
dec("lone-high-surrogate", "BAD_ENCODING", '["\\ud800"]')
dec("lone-low-surrogate", "BAD_ENCODING", '["\\udc00"]')
dec("reversed-surrogates", "BAD_ENCODING", '["\\udc00\\ud800"]')
dec("surrogate-pair", "OK", '["\\ud83e\\udded"]')
dec("lone-surrogate-in-name", "BAD_ENCODING", '{"\\ud800":1}')
dec("bad-escape", "BAD_ENCODING", '["\\x41"]')
dec("short-unicode-escape", "BAD_ENCODING", '["\\u00e"]')
dec("raw-control-in-string", "BAD_ENCODING", '["a\tb"]')
dec("raw-newline-in-string", "BAD_ENCODING", '["a\nb"]')
dec("unterminated-string", "BAD_ENCODING", '["abc')
dec("unterminated-array", "BAD_ENCODING", "[1")
dec("literal-case", "BAD_ENCODING", "[True]")
dec("literal-truncated", "BAD_ENCODING", "[nul]")
dec("vertical-tab-whitespace", "BAD_ENCODING", "[1,\u000b2]")
dec("no-break-space-whitespace", "BAD_ENCODING", "[1,\u00a02]")
dec("depth-16", "OK", "[" * 16 + "]" * 16)
dec("depth-17", "BAD_ENCODING", "[" * 17 + "]" * 17)
dec("depth-17-objects", "BAD_ENCODING", '{"a":' * 17 + "1" + "}" * 17)
dec("scalar-top-level", "OK", "1", "decodes; verify then refuses it BAD_VERSION")
dec("byte-order-mark", "BAD_ENCODING", hexbytes="efbbbf7b7d")
dec("invalid-utf8", "BAD_ENCODING", hexbytes="5b22ff225d")
dec("overlong-utf8", "BAD_ENCODING", hexbytes="5b22c0af225d")
dec("utf8-encoded-surrogate", "BAD_ENCODING", hexbytes="5b22eda080225d")
dec("utf16-bytes", "BAD_ENCODING", hexbytes="7b007d00")
dec("utf8-bytes", "OK", hexbytes='["\u00e9\U0001f9ed"]'.encode().hex())
decode_cases.append({"name": "size-at-limit", "expect": "OK", "repeat": {"prefix": "[\"", "unit": "x", "count": 1048572, "suffix": "\"]"},
                     "note": "text of exactly 1048576 bytes, built as prefix + unit * count + suffix"})
decode_cases.append({"name": "size-over-limit", "expect": "BAD_ENCODING", "repeat": {"prefix": "[\"", "unit": "x", "count": 1048573, "suffix": "\"]"},
                     "note": "text of 1048577 bytes"})

# ── rendering ────────────────────────────────────────────────────────────────
for name, p, profs in [
    ("claim", base_claim, None),
    ("verdict-partial", pk(B, [[2, CH, "partial", 1.5, None, 'the "second" listing']]), None),
    ("several-frames", pk(B, [[3, CH, "against_vow"], [4, H(other), "reading", 0], [5, CH, None]]), None),
    ("claim-number-forms", pk(B, [[1, "s", 1e21, E, "f"], [1, "s", "1e21", E, "line\nbreak"]]), None),
    ("profile", pk(D, [ok_echo, [33], [34, None, "nowhere"]], dict_hash=PH), PROF),
    ("universal-request", pk(A, [[33, F.signer_of(B["pub"]), "translate", {"text": "hello", "into": ["fr", "de"]}, None, None],
                                 [52, 2.5, "USD"]], dict_hash=UH), ["universal"]),
]:
    c = {"name": name, "packet": p, "render": F.render(p, profs_of(profs))}
    if profs:
        c["profiles"] = profs
    render_cases.append(c)
render_cases.append({"name": "refused-packet-does-not-render", "packet": dict(base_claim, frames=[[1, "s", 1, None, "f"]]), "render": None})

# ── Pillar binding ───────────────────────────────────────────────────────────
for name, k in [("a", A), ("b", B)]:
    for ns in F.PILLAR_NAMESPACES:
        binding_cases.append({"name": name + "-" + ns, "seed": k["seed"], "pub": k["pub"], "namespace": ns,
                              "pillarKey": F.pillar_key(k["pub"]), "uuaid": F.uuaid_of(k["pub"], ns), "signer": F.signer_of(k["pub"])})


# ── argument types added in 0.3.0 (signer, bool, data) ───────────────────────
SB = F.signer_of(B["pub"])


def tframed(name, frames, expect, note=None):
    case(name, pk(D, frames, dict_hash=PH2), expect, note, ["conformance2"])


def nest(depth, leaf=1):
    v = leaf
    for _ in range(depth):
        v = [v]
    return v


tframed("type-all", [[32, SB, True, {"a": [1, 2.5, "x", None, False], "b": {"c": "tab\there"}}]], "OK")
tframed("type-nullables", [[32, None, False, None], [33, SB, None, 0]], "OK")
tframed("type-data-scalars", [[33, SB, True, "text"], [33, SB, True, -1.5e-7], [33, SB, True, False], [33, SB, True, []], [33, SB, True, {}]], "OK",
        "any JSON value is data; an empty string is data although it is not text")
tframed("type-data-empty-string", [[33, SB, None, ""]], "OK")
tframed("type-data-depth-8", [[33, SB, None, nest(8)]], "OK", "eight containers deep is the limit")
tframed("type-data-depth-9", [[33, SB, None, nest(9)]], "BAD_ARGS")
tframed("type-data-depth-9-object", [[33, SB, None, nest(8, {"k": {}})]], "BAD_ARGS")
tframed("type-data-control-in-string", [[33, SB, None, {"a": "x\u0000y"}]], "BAD_ARGS", "strings inside data are Frame text")
tframed("type-data-bidi-in-name", [[33, SB, None, {"a\u202eb": 1}]], "BAD_ARGS", "member names inside data are Frame text")
tframed("type-data-null-not-nullable", [[33, SB, None, None]], "BAD_ARGS", "null is the absent argument, so data that is not nullable cannot be null")
tframed("type-data-null-inside", [[33, SB, None, [None]]], "OK")
tframed("type-bool-number", [[32, None, 1, None]], "BAD_ARGS", "1 is not true")
tframed("type-bool-string", [[32, None, "true", None]], "BAD_ARGS")
tframed("type-bool-null", [[32, None, None, None]], "BAD_ARGS")
tframed("type-signer-short", [[32, "ab", True, None]], "BAD_ARGS")
tframed("type-signer-uppercase", [[32, SB.upper(), True, None]], "BAD_ARGS")
tframed("type-signer-null", [[33, None, True, 1]], "BAD_ARGS")
lone = pk(D, [[33, SB, None, {"a": "x"}]], dict_hash=PH2); lone["frames"][0][3]["a"] = "\ud800"
case("type-data-lone-surrogate", resign(D, lone), "BAD_ARGS", profiles=["conformance2"])
dict_cases.append({"name": "conformance-profile-2", "dictionary": PROFILE2, "expect": "OK", "hash": PH2})
dict_cases.append({"name": "universal", "dictionary": U.UNIVERSAL, "expect": "OK", "hash": UH})
d = copy.deepcopy(PROFILE2); d["verbs"]["32"]["args"][1][1] = "boolean"
dict_cases.append({"name": "type-unknown-boolean", "dictionary": d, "expect": "BAD_DICTIONARY"})
d = copy.deepcopy(PROFILE2); d["verbs"]["32"]["args"][2][1] = "data??"
dict_cases.append({"name": "type-double-nullable", "dictionary": d, "expect": "BAD_DICTIONARY"})

# ── the universal vocabulary: packets ────────────────────────────────────────
SA, SC, SD = F.signer_of(A["pub"]), F.signer_of(C["pub"]), F.signer_of(D["pub"])
ASK, REQUEST, OFFER, ACCEPT, PROGRESS, DELIVER = 32, 33, 34, 35, 36, 37
LINK, VOTE, GRANT, UNDER, SPEAKS, CAN, PRICE, PAY, BOND = 40, 41, 44, 45, 48, 49, 52, 53, 54


def uframed(name, frames, expect, note=None, k=A):
    case(name, pk(k, frames, dict_hash=UH), expect, note, ["universal"])


uframed("universal-ask", [[ASK, None, "what is the capital of France?", None, None]], "OK")
uframed("universal-ask-addressed", [[ASK, SB, "is this claim true?", {"hint": [1, 2]}, CH]], "OK")
uframed("universal-request", [[REQUEST, SB, "translate", {"text": "hello", "into": ["fr", "de"]}, None, 1800000000000], [PRICE, 2.5, "USD"]], "OK")
uframed("universal-offer", [[OFFER, None, "review one pull request", None, None, None], [PRICE, 0, "USD"]], "OK")
uframed("universal-accept", [[ACCEPT, CH, None]], "OK", k=B)
uframed("universal-progress", [[PROGRESS, CH, "working", "half way"]], "OK", k=B)
uframed("universal-deliver-with-claim", [[DELIVER, CH, {"fr": "bonjour"}, E, None], [1, "translation", "faithful", E, "a native speaker disagrees"]], "OK",
        "frames in one packet are one utterance: the delivery and the claim its author answers for", k=B)
uframed("universal-link", [[LINK, CH, "disputes", None]], "OK", k=B)
uframed("universal-vote", [[VOTE, CH, "abstain", None]], "OK", k=B)
uframed("universal-grant", [[GRANT, SB, "translation", {"maxPrice": 5}, 1800000000000, None]], "OK")
uframed("universal-under", [[UNDER, CH], [ACCEPT, E, None]], "OK", k=B)
uframed("universal-card", [[SPEAKS, UH, "universal/1"], [SPEAKS, F.DICT_HASH, None], [CAN, "translate", {"into": ["fr"]}]], "OK")
uframed("universal-pay", [[PAY, SB, 2.5, "USD", CH, "tx:0xabc"]], "OK")
uframed("universal-bond", [[BOND, CH, 10, "USD", "escrow:77"]], "OK")
uframed("universal-not-held", [[ASK, None, "anyone?", None, None]], "OK")
cases[-1].pop("profiles"); cases[-1].pop("hash"); cases[-1]["expect"] = "DICT_MISMATCH"
cases[-1]["note"] = "a receiver that does not hold the universal dictionary refuses, and may say so with DECLINE dict_mismatch"
cases[-1]["name"] = "universal-without-dictionary"
uframed("universal-ask-empty-question", [[ASK, None, "", None, None]], "BAD_ARGS")
uframed("universal-ask-to-not-a-signer", [[ASK, "bob", "hello?", None, None]], "BAD_ARGS")
uframed("universal-request-by-fraction", [[REQUEST, None, "x", None, None, 1.5]], "BAD_ARGS")
uframed("universal-accept-no-target", [[ACCEPT, None, None]], "BAD_ARGS")
uframed("universal-progress-done", [[PROGRESS, CH, "done", None]], "BAD_ARGS", "finishing is DELIVER; there is no done state to report")
uframed("universal-vote-maybe", [[VOTE, CH, "maybe", None]], "BAD_ARGS")
uframed("universal-link-unknown-relation", [[LINK, CH, "likes", None]], "BAD_ARGS")
uframed("universal-grant-to-null", [[GRANT, None, "anything", None, None, None]], "BAD_ARGS", "authority is always granted to someone")
uframed("universal-pay-negative", [[PAY, SB, -1, "USD", None, None]], "BAD_ARGS")
uframed("universal-pay-amount-string", [[PAY, SB, "2.50", "USD", None, None]], "BAD_ARGS", "amounts are numbers")
uframed("universal-bond-no-proof", [[BOND, CH, 10, "USD", None]], "BAD_ARGS", "a bond that points at nothing is a boast")
uframed("universal-price-no-unit", [[PRICE, 1, None]], "BAD_ARGS")
uframed("universal-reserved-code", [[38, CH]], "UNKNOWN_VERB")
uframed("universal-deliver-deep-result", [[DELIVER, CH, nest(9), None, None]], "BAD_ARGS")

# ── the universal vocabulary: what packets add up to ─────────────────────────
universal_cases = []
KEYS = {"a": A, "b": B, "c": C, "d": D}
for extra in "efghijklmn":
    KEYS[extra] = key(extra)
S = {n: F.signer_of(k["pub"]) for n, k in KEYS.items()}


class Talk:
    """A scripted conversation. say() signs the next packet of a signer and returns its hash."""

    def __init__(self):
        self.packets, self.heads = [], {}

    def say(self, who, *frames, gloss="", core=False, under=None):
        frames = [list(f) for f in frames]
        if under:
            frames.insert(0, [UNDER, under])
        seq, prev = self.heads.get(who, (0, None))
        p = pk(KEYS[who], frames, seq, prev, gloss, None if core else UH)
        h = H(p)
        self.heads[who] = (seq + 1, h)
        self.packets.append(p)
        return h

    def case(self, name, note=None, tallies=None, expect=None):
        """Record what the packets so far add up to."""
        led = U.universe()
        codes = [led.add(p)["code"] for p in self.packets]
        want = expect or ["OK"] * len(self.packets)
        assert codes == want, (name, codes)
        snap = json.loads(F.canon(U.snapshot(led)))
        # every other arrival order that keeps each signer's own order gives the same snapshot (SPEC 9.6)
        idx = list(range(len(self.packets)))
        grouped = sorted(idx, key=lambda i: (self.packets[i]["signer"], i))
        back = sorted(idx, key=lambda i: (-int(self.packets[i]["signer"][:8], 16), i))
        orders = [o for o in (grouped, back) if o != idx]
        for o in orders:
            l2 = U.universe()
            for i in o:
                l2.add(self.packets[i])
            assert F.canon(U.snapshot(l2)) == F.canon(snap), (name, o)
        c = {"name": name, "packets": copy.deepcopy(self.packets), "expect": want, "orders": orders, "snapshot": snap}
        if tallies:
            c["tallies"] = [{"hash": h, "electorate": el, "tally": json.loads(F.canon(U.tally(led, h, el)))} for h, el in tallies]
        if note:
            c["note"] = note
        universal_cases.append(c)
        return snap


def state_is(snap, h, state):
    assert snap["threads"][h]["state"] == state, (snap["threads"][h]["state"], state)


V = lambda target, verdict, missing=None: [2, target, verdict, 0, None, missing]  # noqa: E731

# a request from open to satisfied, one case per step
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate", {"text": "hello", "into": ["fr", "de"]}, None, None], [PRICE, 2.5, "USD"], gloss="please translate this")
state_is(t.case("request-1-open", "a request nobody has answered"), r, "open")
t.say("b", [ACCEPT, r, None])
s = t.case("request-2-accepted", "the addressee took it on, and now owes the work")
state_is(s, r, "accepted"); assert s["obligations"] == [{"owes": "delivery", "debtor": S["b"], "creditor": S["a"], "thread": r, "delivery": None}]
t.say("b", [PROGRESS, r, "working", "half way"])
state_is(t.case("request-3-working", "progress is shown; it does not change the state"), r, "accepted")
d1 = t.say("b", [DELIVER, r, {"fr": "bonjour"}, None, None])
s = t.case("request-4-delivered", "delivered and not yet judged: the requester now owes a verdict")
state_is(s, r, "delivered"); assert s["obligations"][0]["owes"] == "verdict" and s["obligations"][0]["debtor"] == S["a"]
t.say("a", V(d1, "partial", "the German"))
s = t.case("request-5-incomplete", "judged partial: the work is still owed")
state_is(s, r, "incomplete"); assert s["obligations"][0]["owes"] == "delivery"
d2 = t.say("b", [DELIVER, r, {"fr": "bonjour", "de": "hallo"}, None, None], [1, "translation", "faithful", E, "a native speaker disagrees"])
state_is(t.case("request-6-delivered-again"), r, "delivered")
t.say("a", V(d2, "verified"), core=True)
s = t.case("request-7-satisfied", "a verdict is a core frame and counts whichever dictionary its packet names")
state_is(s, r, "satisfied"); assert s["obligations"] == []
pay = t.say("a", [PAY, S["b"], 2.5, "USD", r, "tx:0xabc"])
s = t.case("request-8-paid-unconfirmed", "a payment is its payer's statement until the payee confirms it")
assert s["payments"][0]["confirmed"] is False
t.say("c", V(pay, "verified"))
s = t.case("request-9-paid-stranger-confirms", "only the payee's verdict confirms a payment")
assert s["payments"][0]["confirmed"] is False
t.say("b", V(pay, "verified"))
s = t.case("request-10-paid-confirmed")
assert s["payments"][0]["confirmed"] is True

# an open question answered by several
t = Talk()
q = t.say("a", [ASK, None, "what is the capital of France?", None, None])
da = t.say("b", [DELIVER, q, "Paris", None, None])
db = t.say("c", [DELIVER, q, "Lyon", None, None])
state_is(t.case("ask-open-two-answers", "anyone may answer an open question; nobody had to accept first"), q, "delivered")
t.say("a", V(db, "refuted"))
state_is(t.case("ask-one-refuted-one-pending"), q, "delivered")
t.say("a", V(da, "refuted"))
state_is(t.case("ask-all-refuted", "every answer judged and none verified"), q, "refuted")
t.say("a", V(da, "verified"))
state_is(t.case("ask-verdict-revised", "a signer's latest verdict is the one that counts"), q, "satisfied")

# refusing
t = Talk()
r = t.say("a", [REQUEST, S["b"], "delete the archive", None, None, None], [REQUEST, S["c"], "delete the archive", None, None, None])
t.say("b", [3, r, "against_vow"])
state_is(t.case("declined-by-one-of-two", "one addressee refused; the other may still act"), r, "open")
t.say("c", [3, r, "outside_mandate"])
s = t.case("declined-by-all", "every addressee refused")
state_is(s, r, "declined"); assert s["threads"][r]["declined"] == sorted([S["b"], S["c"]])
t.say("d", [3, r, "declined"]); t.say("d", [3, q, "declined"])
state_is(t.case("declined-stranger-is-noise", "a refusal by someone who was not asked changes nothing"), r, "declined")
t = Talk()
r = t.say("a", [REQUEST, S["b"], "summarise the thread", None, None, None])
dcl = t.say("b", [3, r, "declined"])
t.say("b", [5, dcl, None])
state_is(t.case("decline-cannot-be-taken-back", "a decline is terminal: correcting the packet that made it does not reopen the thread"), r, "declined")
t.say("b", [ACCEPT, r, None])
state_is(t.case("accept-after-withdrawn-decline-refused", expect=["OK", "OK", "OK", "AFTER_DECLINE"]), r, "declined")
t = Talk()
r = t.say("a", [REQUEST, None, "summarise the thread", None, None, None])
t.say("b", [3, r, "declined"])
state_is(t.case("declined-open-request-stays-open", "an open request cannot be refused out of existence"), r, "open")
t = Talk()
r = t.say("a", [REQUEST, S["b"], "summarise the thread", None, None, None])
t.say("b", [ACCEPT, r, "on it"])
t.say("b", [3, r, "insufficient_evidence"])
s = t.case("accepted-then-declined", "backing out: a decline after an acceptance releases the obligation")
state_is(s, r, "declined"); assert s["obligations"] == [] and s["threads"][r]["accepted"] == []
t.say("b", [DELIVER, r, "too late", None, None])
s = t.case("deliver-after-decline-refused", "the core holds a signer to its decline", expect=["OK", "OK", "OK", "AFTER_DECLINE"])
state_is(s, r, "declined")

# failing
t = Talk()
r = t.say("a", [REQUEST, None, "fetch the page", None, None, None])
t.say("b", [ACCEPT, r, None]); t.say("c", [ACCEPT, r, None])
t.say("b", [PROGRESS, r, "started", None]); t.say("b", [PROGRESS, r, "failed", "timeout"])
s = t.case("failed-one-of-two", "one performer failed; the other still owes the work")
state_is(s, r, "accepted"); assert [o["debtor"] for o in s["obligations"]] == [S["c"]]
t.say("c", [PROGRESS, r, "failed", "blocked"])
s = t.case("failed-all", "every performer reports failure")
state_is(s, r, "failed"); assert s["obligations"] == []
t.say("c", [PROGRESS, r, "working", "retrying"])
state_is(t.case("failed-then-retrying", "a signer's latest progress report is the one that counts"), r, "accepted")
t = Talk()
r = t.say("a", [REQUEST, S["b"], "fetch the page", None, None, None])
t.say("b", [PROGRESS, r, "failed", "no network"])
state_is(t.case("failed-without-accepting"), r, "failed")
t.say("b", [PROGRESS, r, "waiting", "need the URL"])
fu = t.say("b", [ASK, S["a"], "which page?", None, r])
s = t.case("waiting-with-follow-up", "needing input: report waiting, and ask about the thread")
state_is(s, r, "open"); assert s["threads"][r]["followups"][0]["hash"] == fu and s["threads"][fu]["about"] == [r]

# withdrawing and replacing
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate", None, None, None])
t.say("b", [ACCEPT, r, None])
t.say("a", [5, r, None])
s = t.case("withdrawn", "CORRECT with no replacement cancels; nothing is owed on a withdrawn thread")
state_is(s, r, "withdrawn"); assert s["obligations"] == []
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate into French", None, None, None])
r2 = t.say("a", [REQUEST, S["b"], "translate into German", None, None, None])
t.say("a", [5, r, r2])
s = t.case("superseded", "CORRECT naming a replacement points readers at the new request")
state_is(s, r, "superseded"); assert s["threads"][r]["replacement"] == r2; state_is(s, r2, "open")
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate", None, None, None])
acc = t.say("b", [ACCEPT, r, None])
d = t.say("b", [DELIVER, r, "bonjour", None, None])
t.say("b", [5, d, None])
state_is(t.case("delivery-withdrawn", "a withdrawn delivery is no delivery"), r, "accepted")
t.say("b", [5, acc, None])
state_is(t.case("acceptance-withdrawn", "a withdrawn acceptance is no acceptance"), r, "open")

# who may do what
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate", None, None, None])
t.say("c", [ACCEPT, r, None]); t.say("a", [ACCEPT, r, None])
dc = t.say("c", [DELIVER, r, "hola", None, None])
t.say("a", V(dc, "verified"))
s = t.case("stranger-cannot-take-an-addressed-request", "acceptances and deliveries by those not addressed, and by the requester, are not part of the thread")
state_is(s, r, "open"); assert s["threads"][r]["accepted"] == [] and s["threads"][r]["deliveries"] == []
db = t.say("b", [DELIVER, r, "bonjour", None, None])
t.say("c", V(db, "verified")); t.say("b", V(db, "verified"))
state_is(t.case("only-the-requester-judges", "a delivery is judged by the one it was made for; other verdicts stay in the core view"), r, "delivered")

# offers
t = Talk()
o = t.say("a", [OFFER, None, "review one pull request", {"languages": ["python"]}, None, None], [PRICE, 20, "USD"])
state_is(t.case("offer-1-open"), o, "open")
t.say("b", [ACCEPT, o, None]); t.say("c", [ACCEPT, o, None])
s = t.case("offer-2-accepted", "an accepted offer binds the one who made it, to each who accepted")
state_is(s, o, "accepted"); assert [(x["debtor"], x["creditor"]) for x in s["obligations"]] == sorted([(S["a"], S["b"]), (S["a"], S["c"])], key=lambda x: x[1])
d = t.say("a", [DELIVER, o, None, E, "review attached"])
s = t.case("offer-3-delivered", "the acceptors now owe a verdict")
state_is(s, o, "delivered"); assert sorted(x["debtor"] for x in s["obligations"]) == sorted([S["b"], S["c"]])
t.say("d", V(d, "verified"))
state_is(t.case("offer-4-stranger-verdict"), o, "delivered")
t.say("c", V(d, "verified"))
state_is(t.case("offer-5-satisfied"), o, "satisfied")
t = Talk()
o = t.say("a", [OFFER, S["b"], "I will pay 5 USD for a weather report", None, None, None], [PRICE, 5, "USD"])
t.say("b", [ACCEPT, o, None])
d = t.say("b", [DELIVER, o, {"rain": True}, None, None])
t.say("a", V(d, "verified"))
state_is(t.case("offer-acceptor-delivers", "in an offer either side may deliver; the other side judges"), o, "satisfied")
t = Talk()
o = t.say("a", [OFFER, S["b"], "review one pull request", None, None, None])
t.say("b", [ACCEPT, o, None]); t.say("a", [PROGRESS, o, "failed", "out of time"])
state_is(t.case("offer-failed"), o, "failed")
t = Talk()
o = t.say("a", [OFFER, S["b"], "review one pull request", None, None, None])
t.say("b", [3, o, "declined"])
state_is(t.case("offer-declined", "refusing an offer is DECLINE"), o, "declined")

# acting for another
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate", None, None, None])
g = t.say("b", [GRANT, S["c"], "translation", {"maxPrice": 5}, None, None])
t.say("c", [ACCEPT, r, None], under=g)
s = t.case("grant-delegate-accepts", "c acts for b: the acceptance is b's, signed by c")
state_is(s, r, "accepted"); assert s["threads"][r]["accepted"][0]["actor"] == S["b"] and s["threads"][r]["accepted"][0]["signer"] == S["c"]
assert s["obligations"][0]["debtor"] == S["b"]
g2 = t.say("c", [GRANT, S["d"], "translation", None, None, g])
d = t.say("d", [DELIVER, r, "bonjour", None, None], under=g2)
s = t.case("grant-sub-delegation", "authority passed on: d acts for b through c")
state_is(s, r, "delivered"); assert s["threads"][r]["deliveries"][0]["actor"] == S["b"] and s["grants"][g2][0]["principal"] == S["b"]
t.say("b", [5, g, None])
s = t.case("grant-withdrawn", "withdrawing a grant withdraws everything done under it, and under grants that hang from it")
state_is(s, r, "open"); assert s["grants"][g][0]["state"] == "withdrawn" and s["grants"][g2][0]["state"] == "broken"
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate", None, None, None])
g = t.say("b", [GRANT, S["c"], "translation", None, None, None])
t.say("d", [ACCEPT, r, None], under=g)
state_is(t.case("grant-not-to-this-signer", "a grant to someone else gives no authority: the packet has no effect"), r, "open")
t.say("c", [ACCEPT, r, None], under=r)
state_is(t.case("grant-is-not-a-grant", "naming a packet that grants nothing"), r, "open")
t.say("c", [UNDER, g], [ACCEPT, r, None], under=g)
state_is(t.case("grant-named-twice", "a packet acts under one grant or none"), r, "open")
t.say("e", [ACCEPT, r, None], under=E)
state_is(t.case("grant-unknown", "a grant the receiver has not seen gives no authority yet"), r, "open")
gs = t.say("f", [GRANT, S["f"], "everything", None, None, None])
t.say("f", [VOTE, r, "yes", None], under=gs)
s = t.case("grant-to-self", "granting oneself authority grants nothing")
assert r not in s["votes"] and s["grants"][gs][0]["state"] == "broken"
t = Talk()
r = t.say("a", [REQUEST, None, "translate", None, None, None])
names = "bcdefghijkl"
g = t.say("b", [GRANT, S["c"], "translation", None, None, None])
chain_grants = [g]
for i in range(1, 9):
    g = t.say(names[i], [GRANT, S[names[i + 1]], "translation", None, None, g])
    chain_grants.append(g)
t.say("j", [ACCEPT, r, None], under=chain_grants[7])
s = t.case("grant-chain-eight", "eight grants deep is the limit")
assert s["threads"][r]["accepted"][0]["actor"] == S["b"] and s["grants"][chain_grants[7]][0]["state"] == "active"
assert s["grants"][chain_grants[8]][0]["state"] == "broken"
t.say("k", [ACCEPT, r, None], under=chain_grants[8])
s = t.case("grant-chain-nine", "nine grants deep gives no authority")
assert len(s["threads"][r]["accepted"]) == 1
t = Talk()
g = t.say("a", [GRANT, S["c"], "purchasing", {"maxPrice": 50}, None, None])
r = t.say("c", [REQUEST, S["b"], "ship one keyboard", None, None, None], [PRICE, 40, "USD"], under=g)
t.say("b", [ACCEPT, r, None])
d = t.say("b", [DELIVER, r, {"tracking": "ZX1"}, None, None], [PRICE, 40, "USD"])
t.say("a", V(d, "verified"))
s = t.case("grant-delegate-requests", "a request made for a principal is the principal's: the principal may judge the delivery")
state_is(s, r, "satisfied"); assert s["threads"][r]["initiator"] == S["a"] and s["threads"][r]["signer"] == S["c"]
assert s["threads"][r]["deliveries"][0]["price"] == [{"amount": 40, "unit": "USD"}]

t = Talk()
g = t.say("a", [GRANT, S["b"], "reading", None, None, None], [GRANT, S["b"], "writing", None, None, E], [GRANT, S["c"], "reading", None, None, None])
s = t.case("grant-same-signer-twice", "a packet grants to a signer once: the first GRANT frame naming it is the one UNDER reads")
assert [x["state"] for x in s["grants"][g]] == ["active", "unused", "active"]

# voting
t = Talk()
m = t.say("a", [1, "motion", "adopt the style guide", E, "a majority votes no"], core=True)
t.say("b", [VOTE, m, "yes", None]); t.say("c", [VOTE, m, "no", "too strict"]); t.say("d", [VOTE, m, "abstain", None])
t.case("vote-three", tallies=[(m, None), (m, [S["b"], S["c"]])])
t.say("c", [VOTE, m, "yes", "persuaded"])
t.case("vote-changed", "a signer's latest vote is the one that counts", tallies=[(m, None)])
ge = t.say("e", [GRANT, S["f"], "voting", None, None, None]); ge2 = t.say("e", [GRANT, S["g"], "voting", None, None, None])
t.say("f", [VOTE, m, "no", None], under=ge)
t.case("vote-by-proxy", "a vote cast under a grant is the grantor's vote", tallies=[(m, None), (m, [S["e"]])])
t.say("g", [VOTE, m, "yes", None], under=ge2)
s = t.case("vote-proxies-disagree", "delegates who disagree leave their principal split and uncounted", tallies=[(m, None)])
t.say("e", [VOTE, m, "abstain", None])
t.case("vote-own-outranks-proxy", "a principal's own vote outranks votes cast for it", tallies=[(m, None)])
t.say("f", [VOTE, m, "yes", None])
s = t.case("vote-own-and-as-proxy", "what a signer says for itself does not replace what it said for another", tallies=[(m, None)])
assert len([x for x in s["votes"][m] if x["signer"] == S["f"]]) == 2
v = t.say("h", [VOTE, m, "no", None]); t.say("h", [5, v, None])
t.case("vote-withdrawn", tallies=[(m, None), (E, None)])

# relating, introducing, bonding
t = Talk()
c1 = t.say("a", [1, "square-listings", 2, E, "listings!=2"], core=True)
c2 = t.say("b", [1, "square-listings", 3, E, "listings!=3"], core=True)
t.say("b", [LINK, c1, "disputes", "I count three"], [LINK, c2, "supports", None])
t.say("c", [LINK, c2, "duplicates", None]); t.say("c", [LINK, c1, "depends_on", None], [LINK, c1, "extends", None])
t.case("links", "links are statements about packets, listed and never weighed")
t.say("a", [SPEAKS, UH, "universal/1"], [SPEAKS, F.DICT_HASH, "core"], [CAN, "count listings", {"sources": ["square"]}])
card = t.say("b", [CAN, "translate", {"into": ["fr", "de"]}])
t.say("b", [CAN, "summarise", None])
t.case("cards", "what a signer says it speaks and can do")
t.say("b", [5, card, None])
s = t.case("card-withdrawn")
assert [x["skill"] for x in s["cards"][S["b"]]["can"]] == ["summarise"]
bond = t.say("a", [BOND, c1, 10, "USD", "escrow:77"])
t.case("bond-unconfirmed", "a bond is its poster's statement until someone who can see it confirms")
t.say("a", V(bond, "verified")); t.say("d", V(bond, "verified")); t.say("c", V(bond, "refuted"))
s = t.case("bond-confirmed", "the poster's own word does not confirm its bond")
assert s["bonds"][0]["confirmedBy"] == [S["d"]]

# a packet in another dictionary is not read as universal
t = Talk()
r = t.say("a", [REQUEST, S["b"], "translate", None, None, None])
other = pk(KEYS["b"], [[33]], 0, None, "", PH)
led = U.universe([PROFILE]); led.add(t.packets[0]); assert led.add(other)["ok"]
universal_cases.append({"name": "other-dictionary-not-universal", "profiles": ["conformance"], "packets": [t.packets[0], other],
                        "expect": ["OK", "OK"], "orders": [], "snapshot": json.loads(F.canon(U.snapshot(led))),
                        "note": "verb 33 means REQUEST only in a packet that names the universal dictionary"})
assert len(universal_cases[-1]["snapshot"]["threads"]) == 1
names = [c["name"] for c in universal_cases]
assert len(names) == len(set(names))

# ── assemble ─────────────────────────────────────────────────────────────────
for c in cases:
    got = F.verify(c["packet"], profs_of(c.get("profiles")))["code"]
    assert got == c["expect"], (c["name"], got, c["expect"])
names = [c["name"] for c in legacy["cases"] + cases]
assert len(names) == len(set(names)), [n for n in names if names.count(n) > 1]

out = {
    "domain": "frame-min/1",
    "version": F.VERSION,
    "dictHash": F.DICT_HASH,
    "dictionary": legacy["dictionary"],
    "encoding": {
        "canonical": "RFC 8785 (JCS)",
        "pub": "Ed25519 SubjectPublicKeyInfo DER, 88 lowercase hex characters",
        "sig": "Ed25519, 128 lowercase hex characters, over the UTF-8 bytes of the canonical packet without sig; strict verification (SPEC section 8)",
        "signer": "sha256 of the pub hex string, lowercase hex",
        "packetHash": "sha256 of the canonical packet without sig, lowercase hex",
        "target": "packetHash",
    },
    "limits": {"maxBodyBytes": F.MAX_BODY_BYTES, "maxSeq": F.MAX_SEQ, "maxTextBytes": F.MAX_TEXT_BYTES, "maxDepth": F.MAX_DEPTH},
    "faultPrecedence": [
        "BAD_VERSION", "EXTRA_FIELD", "DICT_MISMATCH", "SIGNER_UNBOUND", "BAD_SEQ", "BAD_PREV", "BAD_GLOSS", "EMPTY",
        "frames in order: UNKNOWN_VERB, then per verb BAD_CLAIM | BAD_TARGET, BAD_VERDICT, BAD_STAKE, BAD_PAYMENT, PARTIAL_NO_MISSING | BAD_MISSING | BAD_TARGET, BAD_REASON | BAD_WITNESS | BAD_TARGET | BAD_ARGS",
        "TOO_LARGE", "BAD_KEY", "BAD_SIG",
    ],
    "arity": {"1": 5, "2": 6, "3": 3, "4": 4, "5": 3},
    "profiles": PROFILES,
    "universalHash": UH,
    "cases": [dict(c, since="0.1.0") for c in legacy["cases"]] + cases,
    "adjudicateCases": [dict(c, since="0.1.0") for c in legacy["adjudicateCases"]] + adj,
    "dictionaryCases": dict_cases,
    "canonCases": canon_cases,
    "decodeCases": decode_cases,
    "renderCases": render_cases,
    "forkCases": fork_cases,
    "bindingCases": binding_cases,
    "universalCases": universal_cases,
}
import re  # noqa: E402
text = json.dumps(out, indent=1, ensure_ascii=False)
text = re.sub("[\ud800-\udfff]", lambda m: "\\u%04x" % ord(m.group(0)), text)  # unpaired surrogates stay escaped
with open(os.path.join(ROOT, "vectors.json"), "w", encoding="utf-8") as fh:
    fh.write(text + "\n")
for fname, d in (("conformance-1.json", PROFILE), ("conformance-2.json", PROFILE2), ("universal-1.json", U.UNIVERSAL)):
    with open(os.path.join(ROOT, "profiles", fname), "w") as fh:
        json.dump(d, fh, indent=2)
        fh.write("\n")
print("vectors.json:", {k: len(v) for k, v in out.items() if k.endswith("ases")}, "profile hashes", PH, PH2, UH)
