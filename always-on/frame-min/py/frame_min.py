"""frame_min — second implementation of Frame/1 (core dictionary frame-min/1).

Written from SPEC.md, standard library only, with its own Ed25519 arithmetic,
so that it shares no cryptographic or JSON code with the JavaScript reference.
Section numbers (§) refer to SPEC.md. Python >= 3.9.
"""
import base64
import hashlib
import math
import re
from decimal import Decimal

VERSION = "0.3.0"

# ───────────────────────────── §6 core dictionary (frozen) ───────────────────
VERBS = {1: "CLAIM", 2: "VERDICT", 3: "DECLINE", 4: "WITNESS", 5: "CORRECT"}
DICTIONARY = {
    "domain": "frame-min/1",
    "verbs": {str(k): v for k, v in VERBS.items()},
    "verdicts": ["verified", "refuted", "partial"],
    "declineReasons": ["outside_mandate", "insufficient_evidence", "against_vow", "red_line",
                       "declined", "unknown_verb", "dict_mismatch"],
}

# ───────────────────────────── §3 data model predicates ──────────────────────
MAX_BODY_BYTES = 65536
MAX_SEQ = 2 ** 53 - 1
_HEX64 = re.compile(r"[0-9a-f]{64}\Z")
_HEX128 = re.compile(r"[0-9a-f]{128}\Z")
SPKI_PREFIX = "302a300506032b6570032100"
_PUB = re.compile(r"302a300506032b6570032100[0-9a-f]{64}\Z")


def _is_num(v):
    """A JSON number: int or float, never bool, finite."""
    return type(v) in (int, float) and math.isfinite(v)


def _is_int(v):
    """An integer by VALUE: JSON 1, 1.0 and 1e0 are the same number."""
    return _is_num(v) and float(v) == v and float(v).is_integer()


def _is_uint(v):
    return _is_int(v) and 0 <= v <= MAX_SEQ


def _is_amount(v):
    return _is_num(v) and v >= 0


def _is_hash(v):
    return type(v) is str and _HEX64.match(v) is not None


def is_text(s):
    """Frame text (§3.3)."""
    if type(s) is not str:
        return False
    for ch in s:
        c = ord(ch)
        if c < 0x20 and c not in (0x0A, 0x09):
            return False
        if 0x7F <= c <= 0x9F:
            return False
        if 0x202A <= c <= 0x202E or 0x2066 <= c <= 0x2069:
            return False
        if 0xD800 <= c <= 0xDFFF:  # a Python str holds a surrogate only when it is unpaired
            return False
    return True


def _is_words(s):
    return is_text(s) and len(s) > 0


MAX_DATA_DEPTH = 8


def is_data(v, depth=0):
    """Frame data (§3.5)."""
    if v is None or v is True or v is False:
        return True
    if type(v) is str:
        return is_text(v)
    if type(v) in (int, float):
        return _is_num(v)
    if depth >= MAX_DATA_DEPTH:
        return False
    if type(v) is list:
        return all(is_data(x, depth + 1) for x in v)
    if type(v) is dict:
        return all(is_text(k) and is_data(x, depth + 1) for k, x in v.items())
    return False


# ───────────────────────────── §4 canonical form and hashing ─────────────────
def _number(v):
    """ECMAScript Number::toString, as RFC 8785 §3.2.2.3 requires."""
    f = float(v)
    if not math.isfinite(f):
        raise TypeError("canon: non-finite number")
    if f == 0:
        return "0"
    sign = "-" if f < 0 else ""
    t = Decimal(repr(abs(f))).as_tuple()  # repr() is the shortest round-trip decimal
    digits = "".join(map(str, t.digits)).lstrip("0")
    exp = t.exponent
    stripped = digits.rstrip("0")
    exp += len(digits) - len(stripped)
    digits = stripped
    k, n = len(digits), len(digits) + exp  # value = 0.digits * 10^n
    if k <= n <= 21:
        return sign + digits + "0" * (n - k)
    if 0 < n <= 21:
        return sign + digits[:n] + "." + digits[n:]
    if -6 < n <= 0:
        return sign + "0." + "0" * (-n) + digits
    e = n - 1
    mant = digits[0] + ("." + digits[1:] if k > 1 else "")
    return sign + mant + "e" + ("+" if e >= 0 else "-") + str(abs(e))


_ESC = {'"': '\\"', "\\": "\\\\", "\b": "\\b", "\f": "\\f", "\n": "\\n", "\r": "\\r", "\t": "\\t"}


def _string(s):
    out = ['"']
    for ch in s:
        c = ord(ch)
        if ch in _ESC:
            out.append(_ESC[ch])
        elif c < 0x20 or 0xD800 <= c <= 0xDFFF:
            out.append("\\u%04x" % c)
        else:
            out.append(ch)
    out.append('"')
    return "".join(out)


def canon(v):
    """RFC 8785 (JCS) serialization of an I-JSON value."""
    if v is None:
        return "null"
    if v is True:
        return "true"
    if v is False:
        return "false"
    if type(v) is str:
        return _string(v)
    if type(v) in (int, float):
        return _number(v)
    if type(v) in (list, tuple):
        return "[" + ",".join(canon(x) for x in v) + "]"
    if type(v) is dict:
        if any(type(k) is not str for k in v):
            raise TypeError("canon: non-string member name")
        keys = sorted(v, key=lambda k: k.encode("utf-16-be", "surrogatepass"))  # UTF-16 code unit order
        return "{" + ",".join(_string(k) + ":" + canon(v[k]) for k in keys) + "}"
    raise TypeError("canon: not a JSON value")


def sha256(s):
    return hashlib.sha256(s.encode("utf-8", "surrogatepass") if type(s) is str else s).hexdigest()


DICT_HASH = sha256(canon(DICTIONARY))


def _body(p):
    return canon({k: v for k, v in p.items() if k != "sig"})


def hash_of(p):
    """Packet hash (§4.3). Defined for any JSON object."""
    return sha256(_body(p))


# ───────────────────────────── §8 strict Ed25519 (own arithmetic) ────────────
_P = 2 ** 255 - 19
_L = 2 ** 252 + 27742317777372353535851937790883648493
_D = (-121665 * pow(121666, _P - 2, _P)) % _P
_SQRT_M1 = pow(2, (_P - 1) // 4, _P)
_IDENTITY = (0, 1, 1, 0)
_IDENTITY_ENC = bytes([1]) + bytes(31)


def _add(a, b):
    A = (a[1] - a[0]) * (b[1] - b[0]) % _P
    B = (a[1] + a[0]) * (b[1] + b[0]) % _P
    C = 2 * a[3] * b[3] * _D % _P
    Dd = 2 * a[2] * b[2] % _P
    E, F, G, H = B - A, Dd - C, Dd + C, B + A
    return (E * F % _P, G * H % _P, F * G % _P, E * H % _P)


def _mul(k, pt):
    r, q = _IDENTITY, pt
    while k > 0:
        if k & 1:
            r = _add(r, q)
        q = _add(q, q)
        k >>= 1
    return r


def _is_identity(a):
    return a[0] % _P == 0 and (a[1] - a[2]) % _P == 0


def _decode_point(b):
    """The point a 32-byte string canonically encodes, else None."""
    n = int.from_bytes(b, "little")
    sign, y = n >> 255, n & ((1 << 255) - 1)
    if y >= _P:
        return None
    y2 = y * y % _P
    x2 = (y2 - 1) * pow(_D * y2 + 1, _P - 2, _P) % _P
    x = pow(x2, (_P + 3) // 8, _P)
    if (x * x - x2) % _P != 0:
        x = x * _SQRT_M1 % _P
    if (x * x - x2) % _P != 0:
        return None
    if x == 0 and sign == 1:
        return None
    if x & 1 != sign:
        x = _P - x
    return (x, y, 1, x * y % _P)


def _encode_point(a):
    zi = pow(a[2], _P - 2, _P)
    x, y = a[0] * zi % _P, a[1] * zi % _P
    return (y | ((x & 1) << 255)).to_bytes(32, "little")


_BASE = _decode_point((4 * pow(5, _P - 2, _P) % _P).to_bytes(32, "little"))
_key_cache = {}


def is_strict_key(pub):
    """§8.2: canonical encoding of a point in the prime-order subgroup, not the identity."""
    if type(pub) is not str or not _PUB.match(pub):
        return False
    ok = _key_cache.get(pub)
    if ok is None:
        A = _decode_point(bytes.fromhex(pub[len(SPKI_PREFIX):]))
        ok = A is not None and not _is_identity(A) and _is_identity(_mul(_L, A))
        if len(_key_cache) >= 4096:
            _key_cache.clear()
        _key_cache[pub] = ok
    return ok


def _sig_ok(pub, msg, sig):
    """§8.3: strict, cofactorless check. Caller has already checked the key."""
    if type(sig) is not str or not _HEX128.match(sig):
        return False
    raw = bytes.fromhex(sig)
    r_enc, s = raw[:32], int.from_bytes(raw[32:], "little")
    if r_enc == _IDENTITY_ENC or s >= _L:
        return False
    a_enc = bytes.fromhex(pub[len(SPKI_PREFIX):])
    A = _decode_point(a_enc)
    k = int.from_bytes(hashlib.sha512(r_enc + a_enc + msg).digest(), "little") % _L
    neg_a = (-A[0] % _P, A[1], A[2], -A[3] % _P)
    return _encode_point(_add(_mul(s, _BASE), _mul(k, neg_a))) == r_enc


# ───────────────────────────── keys and signing ──────────────────────────────
def key_from_seed(seed_hex):
    """Deterministic key from a 32-byte Ed25519 seed (hex)."""
    if type(seed_hex) is not str or not _HEX64.match(seed_hex):
        raise TypeError("key_from_seed: 64 lowercase hex chars")
    h = hashlib.sha512(bytes.fromhex(seed_hex)).digest()
    a = int.from_bytes(h[:32], "little") & ((1 << 254) - 8) | (1 << 254)
    return {"pub": SPKI_PREFIX + _encode_point(_mul(a, _BASE)).hex(), "seed": seed_hex}


def _sign(key, msg):
    h = hashlib.sha512(bytes.fromhex(key["seed"])).digest()
    a = int.from_bytes(h[:32], "little") & ((1 << 254) - 8) | (1 << 254)
    a_enc = bytes.fromhex(key["pub"][len(SPKI_PREFIX):])
    r = int.from_bytes(hashlib.sha512(h[32:] + msg).digest(), "little") % _L
    r_enc = _encode_point(_mul(r, _BASE))
    k = int.from_bytes(hashlib.sha512(r_enc + a_enc + msg).digest(), "little") % _L
    return (r_enc + ((r + k * a) % _L).to_bytes(32, "little")).hex()


def signer_of(pub):
    return sha256(pub)


def packet(key, frames, seq=0, prev=None, gloss="", dict_hash=None):
    """Unchecked signer: signs what it is given."""
    p = {"v": 1, "dict": dict_hash or DICT_HASH, "signer": sha256(key["pub"]), "pub": key["pub"],
         "seq": seq, "prev": prev, "frames": frames, "gloss": gloss}
    p["sig"] = _sign(key, _body(p).encode("utf-8"))
    return p


# ───────────────────────────── §11 profiles ──────────────────────────────────
_DOMAIN = re.compile(r"frame-profile/[a-z0-9]+(-[a-z0-9]+)*/[1-9][0-9]{0,8}\Z")
_VERB_NAME = re.compile(r"[A-Z][A-Z0-9_]{0,31}\Z")
_IDENT = re.compile(r"[a-z][A-Za-z0-9]{0,31}\Z")
_ENUM_VALUE = re.compile(r"[a-z0-9_]{1,64}\Z")
_CODE = re.compile(r"[1-9][0-9]{1,4}\Z")
_BASE_TYPES = ("target", "hash", "signer", "text", "uint", "number", "amount", "bool", "data")
PROFILE_VERB_MIN, PROFILE_VERB_MAX = 32, 65535


def profile(d):
    """Validate a profile dictionary (§11.2)."""
    def bad(why):
        return {"ok": False, "code": "BAD_DICTIONARY", "why": why}
    if type(d) is not dict or set(d) != {"domain", "core", "verbs", "enums"}:
        return bad("members")
    if type(d["domain"]) is not str or not _DOMAIN.match(d["domain"]) or len(d["domain"]) > 64:
        return bad("domain")
    if d["core"] != DICT_HASH:
        return bad("core")
    if type(d["enums"]) is not dict or type(d["verbs"]) is not dict:
        return bad("shape")
    for name, values in d["enums"].items():
        if not _IDENT.match(name):
            return bad("enum-name")
        if (type(values) is not list or not values
                or any(type(v) is not str or not _ENUM_VALUE.match(v) for v in values)
                or len(set(values)) != len(values)):
            return bad("enum-values")
    verbs, names = {}, set(VERBS.values())
    if not d["verbs"]:
        return bad("no-verbs")
    for code, definition in d["verbs"].items():
        if not _CODE.match(code) or not PROFILE_VERB_MIN <= int(code) <= PROFILE_VERB_MAX:
            return bad("verb-code")
        if type(definition) is not dict or set(definition) != {"name", "args"}:
            return bad("verb-members")
        name = definition["name"]
        if type(name) is not str or not _VERB_NAME.match(name) or name in names:
            return bad("verb-name")
        names.add(name)
        if type(definition["args"]) is not list or len(definition["args"]) > 16:
            return bad("args")
        arg_names, args = set(), []
        for a in definition["args"]:
            if type(a) is not list or len(a) != 2 or type(a[0]) is not str or type(a[1]) is not str:
                return bad("arg")
            if not _IDENT.match(a[0]) or a[0] in arg_names:
                return bad("arg-name")
            arg_names.add(a[0])
            nullable = a[1].endswith("?")
            base = a[1][:-1] if nullable else a[1]
            if base.startswith("enum:"):
                if base[5:] not in d["enums"]:
                    return bad("arg-enum")
            elif base not in _BASE_TYPES:
                return bad("arg-type")
            args.append((a[0], base, nullable))
        verbs[int(code)] = {"name": name, "args": args}
    try:
        text = canon(d)
    except TypeError:
        return bad("not-json")
    if len(text.encode("utf-8", "surrogatepass")) > MAX_BODY_BYTES:
        return bad("too-large")
    return {"ok": True, "hash": sha256(text), "domain": d["domain"], "verbs": verbs, "enums": d["enums"]}


def registry(dicts):
    """hash -> compiled profile. Raises ValueError on an invalid dictionary."""
    if type(dicts) is dict:
        return dicts
    reg = {}
    for d in dicts or []:
        pr = profile(d)
        if not pr["ok"]:
            raise ValueError("invalid profile dictionary: " + pr["why"])
        reg[pr["hash"]] = pr
    return reg


def _arg_ok(arg, v, enums):
    _, base, nullable = arg
    if v is None:
        return nullable
    if base in ("target", "hash", "signer"):
        return _is_hash(v)
    if base == "text":
        return _is_words(v)
    if base == "uint":
        return _is_uint(v)
    if base == "number":
        return _is_num(v)
    if base == "amount":
        return _is_amount(v)
    if base == "bool":
        return v is True or v is False
    if base == "data":
        return is_data(v)
    return type(v) is str and v in enums[base[5:]]


# ───────────────────────────── §7 verification ───────────────────────────────
PACKET_KEYS = ("v", "dict", "signer", "pub", "seq", "prev", "frames", "gloss", "sig")


def _no(code):
    return {"ok": False, "code": code}


def _check_core_frame(f):
    verb, n = int(f[0]), len(f)
    if verb == 1:
        if (n != 5 or not _is_words(f[1]) or not (is_text(f[2]) or _is_num(f[2]))
                or not _is_hash(f[3]) or not _is_words(f[4])):
            return "BAD_CLAIM"
        return None
    if verb == 2:
        if n != 6 or not _is_hash(f[1]):
            return "BAD_TARGET"
        if type(f[2]) is not str or f[2] not in DICTIONARY["verdicts"]:
            return "BAD_VERDICT"
        if not _is_amount(f[3]):
            return "BAD_STAKE"
        if not (f[4] is None or _is_amount(f[4]) or _is_words(f[4])):
            return "BAD_PAYMENT"
        if f[2] == "partial":
            if not _is_words(f[5]):
                return "PARTIAL_NO_MISSING"
        elif not (f[5] is None or is_text(f[5])):
            return "BAD_MISSING"
        return None
    if verb == 3:
        if n != 3 or not _is_hash(f[1]):
            return "BAD_TARGET"
        if type(f[2]) is not str or f[2] not in DICTIONARY["declineReasons"]:
            return "BAD_REASON"
        return None
    if verb == 4:
        if n != 4 or not _is_hash(f[1]) or not _is_words(f[2]) or not _is_amount(f[3]):
            return "BAD_WITNESS"
        return None
    if n != 3 or not _is_hash(f[1]) or not (f[2] is None or is_text(f[2])):
        return "BAD_TARGET"
    return None


def verify(p, profiles=None):
    """Verify one packet (§7). Total: returns a result for any input."""
    if type(p) is not dict or not _is_num(p.get("v")) or p.get("v") != 1:
        return _no("BAD_VERSION")
    if any(k not in PACKET_KEYS for k in p):
        return _no("EXTRA_FIELD")
    prof = None
    if p.get("dict") != DICT_HASH:
        try:
            reg = registry(profiles)
        except ValueError:
            reg = {}
        prof = reg.get(p.get("dict")) if type(p.get("dict")) is str else None
        if prof is None:
            return _no("DICT_MISMATCH")
    pub = p.get("pub")
    if type(pub) is not str or not _PUB.match(pub) or p.get("signer") != sha256(pub):
        return _no("SIGNER_UNBOUND")
    if not _is_uint(p.get("seq")):
        return _no("BAD_SEQ")
    if not (("prev" in p and p["prev"] is None) or _is_hash(p.get("prev"))):
        return _no("BAD_PREV")
    if not is_text(p.get("gloss")):
        return _no("BAD_GLOSS")
    frames = p.get("frames")
    if type(frames) is not list or not frames:
        return _no("EMPTY")
    for f in frames:
        if type(f) is not list or not f or not _is_int(f[0]):
            return _no("UNKNOWN_VERB")
        verb = int(f[0])
        if verb in VERBS:
            fault = _check_core_frame(f)
            if fault:
                return _no(fault)
        else:
            definition = prof["verbs"].get(verb) if prof else None
            if definition is None:
                return _no("UNKNOWN_VERB")
            args = definition["args"]
            if len(f) != len(args) + 1 or not all(_arg_ok(a, f[j + 1], prof["enums"]) for j, a in enumerate(args)):
                return _no("BAD_ARGS")
    text = _body(p)
    raw = text.encode("utf-8")
    if len(raw) > MAX_BODY_BYTES:
        return _no("TOO_LARGE")
    if not is_strict_key(pub):
        return _no("BAD_KEY")
    if not _sig_ok(pub, raw, p.get("sig")):
        return _no("BAD_SIG")
    return {"ok": True, "code": "OK", "hash": sha256(text)}


def _targets_of(f, prof):
    verb = int(f[0])
    if 2 <= verb <= 5:
        return [f[1]]
    definition = prof["verbs"].get(verb) if prof else None
    if not definition:
        return []
    return [f[j + 1] for j, a in enumerate(definition["args"]) if a[1] == "target" and f[j + 1] is not None]


# ───────────────────────────── §9 adjudication ───────────────────────────────
class Ledger:
    """A receiver's ledger (§9)."""

    def __init__(self, profiles=None, require_genesis=False):
        self.reg = registry(profiles)
        self.require_genesis = require_genesis
        self.results, self.seen, self.chains = {}, {}, {}
        self.corrected, self.verdicts, self.witnesses = {}, {}, {}
        self.accepted = []

    def add(self, p):
        v = verify(p, self.reg)
        if not v["ok"]:
            return v
        h = v["hash"]
        # A packet that linked is settled: delivering it again returns the first result (§9.4).
        # One that did not link may be presented again, e.g. once its predecessor has arrived.
        if h in self.results and self.results[h]["linked"]:
            return dict(self.results[h], duplicate=True)
        prof = None if p["dict"] == DICT_HASH else self.reg[p["dict"]]
        chain = self.chains.setdefault(p["pub"], {"last": None, "declined": set(), "by_seq": {}, "by_prev": {}})

        code, declined_here = "OK", set()
        for f in p["frames"]:
            verb = int(f[0])
            if verb == 3:
                declined_here.add(f[1])
                continue
            if any(t in chain["declined"] or t in declined_here for t in _targets_of(f, prof)):
                code = "AFTER_DECLINE"
                break
            if verb == 5:
                author = self.seen.get(f[1])
                if author is None:
                    code = "CORRECT_UNKNOWN_TARGET"
                    break
                if author != p["pub"]:
                    code = "CORRECT_NOT_AUTHOR"
                    break

        last = chain["last"]
        if last:
            linked = p["seq"] > last["seq"] and p["prev"] == last["hash"]
        else:
            linked = p["prev"] is None if self.require_genesis else True
        fork = next((x for x in (chain["by_seq"].get(p["seq"]), chain["by_prev"].get(p["prev"])) if x and x != h), None)
        if code == "OK" and not linked:
            code = "CONTINUITY_BREAK"
        if linked:
            chain["last"] = {"seq": p["seq"], "hash": h}
        chain["by_seq"].setdefault(p["seq"], h)
        chain["by_prev"].setdefault(p["prev"], h)
        self.seen[h] = p["pub"]

        if code == "OK":
            self.accepted.append({"hash": h, "signer": p["signer"], "pub": p["pub"], "seq": p["seq"],
                                  "dict": p["dict"], "frames": p["frames"]})
            for i, f in enumerate(p["frames"]):
                verb = int(f[0])
                if verb == 2:
                    self.verdicts.setdefault(f[1], []).append(
                        {"signer": p["signer"], "verdict": f[2], "stake": f[3], "payment": f[4], "missing": f[5],
                         "hash": h, "seq": p["seq"], "i": i})
                elif verb == 3:
                    chain["declined"].add(f[1])
                elif verb == 4:
                    self.witnesses.setdefault(f[1], []).append(
                        {"signer": p["signer"], "domain": f[2], "stake": f[3], "hash": h, "seq": p["seq"], "i": i})
                elif verb == 5:
                    self.corrected[f[1]] = f[2]
        res = {"ok": code == "OK", "code": code, "hash": h, "linked": linked}
        if fork:
            res["fork"] = fork  # §9.5: hash of the packet this one forks from
        self.results[h] = res
        return res

    @staticmethod
    def _listed(entries):
        # by (signer, seq, frame), never by arrival, so that views too are independent of interleaving
        ordered = sorted(entries, key=lambda x: (x["signer"], x["seq"], x["i"]))
        return [{k: v for k, v in x.items() if k not in ("seq", "i")} for x in ordered]

    def view(self, h):
        r = self.results.get(h)
        return {"known": r is not None, "accepted": bool(r and r["ok"]),
                "corrected": h in self.corrected, "replacement": self.corrected.get(h),
                "verdicts": self._listed(self.verdicts.get(h, [])),
                "witnesses": self._listed(self.witnesses.get(h, []))}

    def packets(self):
        """Every accepted packet, ordered by (signer, seq)."""
        return sorted(self.accepted, key=lambda x: (x["signer"], x["seq"]))

    def corrections(self):
        return dict(self.corrected)


def adjudicate(packets, profiles=None, require_genesis=False):
    led = Ledger(profiles, require_genesis)
    return [led.add(p) for p in packets]


def is_fork(p, q, profiles=None):
    """§9.5: two verified, distinct packets from one signer that share a seq or a prev."""
    a, b = verify(p, profiles), verify(q, profiles)
    return bool(a["ok"] and b["ok"] and p["pub"] == q["pub"] and a["hash"] != b["hash"]
                and (float(p["seq"]) == float(q["seq"]) or p["prev"] == q["prev"]))


# ───────────────────────────── §10 rendering ─────────────────────────────────
_CORE_ARGS = {1: ["subject", "value", "evidence", "falsifier"],
              2: ["target", "verdict", "stake", "payment", "missing"],
              3: ["target", "reason"], 4: ["head", "domain", "stake"], 5: ["target", "replacement"]}


def render(p, profiles=None):
    """Canonical rendering (§10.2): one line per frame, derived only from the frames."""
    v = verify(p, profiles)
    if not v["ok"] and v["code"] not in ("TOO_LARGE", "BAD_KEY", "BAD_SIG"):
        return None
    prof = None if p["dict"] == DICT_HASH else registry(profiles)[p["dict"]]
    lines = []
    for f in p["frames"]:
        verb = int(f[0])
        if verb in VERBS:
            name, names = VERBS[verb], _CORE_ARGS[verb]
        else:
            name, names = prof["verbs"][verb]["name"], [a[0] for a in prof["verbs"][verb]["args"]]
        lines.append(" ".join([name] + [n + "=" + canon(f[j + 1]) for j, n in enumerate(names)]))
    return "\n".join(lines)


# ───────────────────────────── §12 strict text decoding ──────────────────────
MAX_TEXT_BYTES, MAX_DEPTH = 1048576, 16
_NUMBER = re.compile(r"-?(0|[1-9][0-9]*)(\.[0-9]+)?([eE][+-]?[0-9]+)?")
_HEX4 = re.compile(r"[0-9a-fA-F]{4}\Z")
_SIMPLE_ESC = {'"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}


class _Bad(Exception):
    pass


def decode(text):
    """Decode packet text (§12). Accepts str or UTF-8 bytes."""
    bad = {"ok": False, "code": "BAD_ENCODING"}
    if type(text) in (bytes, bytearray):
        if len(text) > MAX_TEXT_BYTES:
            return bad
        try:
            text = bytes(text).decode("utf-8")
        except UnicodeDecodeError:
            return bad
    elif type(text) is str:
        try:
            if len(text.encode("utf-8")) > MAX_TEXT_BYTES:
                return bad
        except UnicodeEncodeError:
            return bad
    else:
        return bad
    n = len(text)
    pos = [0]

    def ws():
        i = pos[0]
        while i < n and text[i] in " \t\n\r":
            i += 1
        pos[0] = i

    def peek():
        return text[pos[0]] if pos[0] < n else ""

    def take():
        ch = peek()
        pos[0] += 1
        return ch

    def string():
        units = []  # UTF-16 code units, so that surrogate pairing is judged exactly as in JSON
        pos[0] += 1
        while True:
            if pos[0] >= n:
                raise _Bad()
            ch = take()
            c = ord(ch)
            if ch == '"':
                break
            if c < 0x20:
                raise _Bad()
            if ch != "\\":
                if c > 0xFFFF:
                    c -= 0x10000
                    units += [0xD800 + (c >> 10), 0xDC00 + (c & 0x3FF)]
                else:
                    units.append(c)
                continue
            e = take()
            if e == "u":
                h = text[pos[0]:pos[0] + 4]
                if not _HEX4.match(h):
                    raise _Bad()
                units.append(int(h, 16))
                pos[0] += 4
            elif e in _SIMPLE_ESC:
                units.append(ord(_SIMPLE_ESC[e]))
            else:
                raise _Bad()
        out, i = [], 0
        while i < len(units):
            u = units[i]
            if 0xD800 <= u <= 0xDBFF:
                if i + 1 >= len(units) or not 0xDC00 <= units[i + 1] <= 0xDFFF:
                    raise _Bad()
                out.append(chr(0x10000 + ((u - 0xD800) << 10) + (units[i + 1] - 0xDC00)))
                i += 2
            elif 0xDC00 <= u <= 0xDFFF:
                raise _Bad()
            else:
                out.append(chr(u))
                i += 1
        return "".join(out)

    def value(depth):
        ws()
        ch = peek()
        if ch == "{":
            if depth >= MAX_DEPTH:
                raise _Bad()
            pos[0] += 1
            o = {}
            ws()
            if peek() == "}":
                pos[0] += 1
                return o
            while True:
                ws()
                if peek() != '"':
                    raise _Bad()
                k = string()
                if k in o:
                    raise _Bad()
                ws()
                if take() != ":":
                    raise _Bad()
                o[k] = value(depth + 1)
                ws()
                s = take()
                if s == "}":
                    return o
                if s != ",":
                    raise _Bad()
        if ch == "[":
            if depth >= MAX_DEPTH:
                raise _Bad()
            pos[0] += 1
            a = []
            ws()
            if peek() == "]":
                pos[0] += 1
                return a
            while True:
                a.append(value(depth + 1))
                ws()
                s = take()
                if s == "]":
                    return a
                if s != ",":
                    raise _Bad()
        if ch == '"':
            return string()
        for lit, val in (("true", True), ("false", False), ("null", None)):
            if text.startswith(lit, pos[0]):
                pos[0] += len(lit)
                return val
        m = _NUMBER.match(text, pos[0])
        if not m:
            raise _Bad()
        try:
            num = float(m.group(0))
        except (ValueError, OverflowError):
            raise _Bad()
        if not math.isfinite(num):
            raise _Bad()
        pos[0] = m.end()
        return num

    try:
        v = value(0)
        ws()
        if pos[0] != n:
            return bad
        return {"ok": True, "value": v}
    except _Bad:
        return bad


def verify_text(text, profiles=None):
    d = decode(text)
    return verify(d["value"], profiles) if d["ok"] else d


# ───────────────────────────── §13 Pillar binding ────────────────────────────
PILLAR_NAMESPACES = ("foundation", "pillar", "agentnet")
PILLAR_PAYLOAD_TYPE = "frame/1"
_UUAID = re.compile(r"uuaid:([a-z]+):agent:[0-9a-f-]{36}\Z")


def pillar_key(pub):
    if type(pub) is not str or not _PUB.match(pub):
        raise TypeError("pillar_key: not a Frame pub")
    return pub[len(SPKI_PREFIX):]


def uuaid_of(pub, namespace="foundation"):
    """The self-certifying UUAID a Frame pub derives in a Pillar namespace (§13.1)."""
    if namespace not in PILLAR_NAMESPACES:
        raise TypeError("uuaid_of: not a self-certifying namespace")
    h = hashlib.sha256(bytes.fromhex(pillar_key(pub))).hexdigest()[:32]
    return "uuaid:%s:agent:%s-%s-%s-%s-%s" % (namespace, h[:8], h[8:12], h[12:16], h[16:20], h[20:32])


def signed_by(p, uuaid):
    m = _UUAID.match(uuaid) if type(uuaid) is str else None
    if not m or m.group(1) not in PILLAR_NAMESPACES or type(p) is not dict:
        return False
    pub = p.get("pub")
    if type(pub) is not str or not _PUB.match(pub):
        return False
    return uuaid_of(pub, m.group(1)) == uuaid


def from_pillar_payload(payload):
    if type(payload) is not dict or not _is_num(payload.get("v")) or payload.get("v") != 1:
        return None
    if payload.get("type") != PILLAR_PAYLOAD_TYPE:
        return None
    packets = payload.get("packets")
    if type(packets) is not list or not 1 <= len(packets) <= 64:
        return None
    return packets


_B64 = re.compile(r"(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?\Z")


def digest_of(data):
    """§13.8 The digest a frame uses to name bytes that travel beside it."""
    return hashlib.sha256(data).hexdigest()


def attachment_for(payload, digest):
    """§13.8 The attachment of a payload whose bytes have this digest, or None. Names are not trusted."""
    if type(payload) is not dict or type(payload.get("attachments")) is not list or not _is_hash(digest):
        return None
    for a in payload["attachments"]:
        if type(a) is not dict or type(a.get("dataB64")) is not str or not _B64.match(a["dataB64"]):
            continue
        data = base64.b64decode(a["dataB64"])
        if digest_of(data) == digest:
            return {"name": a["name"] if type(a.get("name")) is str else "",
                    "mime": a["mime"] if type(a.get("mime")) is str else "", "bytes": data}
    return None
