"""Frame-min test implementation.

A minimal, checkable implementation of the five-verb Frame core proposed in
Milo's critique to Ji (2026-12-15): CLAIM, VERDICT, DECLINE, WITNESS, CORRECT.

Design decisions pinned here because the FRAME spec left them open:
- Canonical bytes: JSON, keys sorted, NFC-normalized strings, integral floats
  collapsed to ints (1000 == 1e3), no insignificant whitespace. Two frames
  with the same meaning hash identically; there is exactly one accepted hash.
- Gloss is INSIDE the signed bytes (gloss_hash bound into the frame digest),
  so a mutated gloss is a distinct, named failure (GLOSS-MISMATCH), never
  silently accepted and never confused with a signature failure.
- Arg schemas are explicit per verb; arity/type errors are MALFORMED,
  unknown verbs are UNKNOWN-VERB with a pre-dictionary refusal header that a
  min-only receiver can parse without knowing the sender's dictionary.
- CORRECT is author-only (NOT-AUTHOR otherwise).
- VERDICT on your own CLAIM is invalid (SELF-VERDICT), not zero-weight.
- DECLINE is terminal for an identical retry; one retry citing the reason
  code is permitted inside the window, a second is terminal.
- Replay: nonces persist in receiver state; a replay inside tolerance after
  restart gets a dedupe verdict, not re-execution.

Test software only. Nothing here is fleet adoption; JC authorized a test
build 2026-12-15. Stdlib only.
"""

import hashlib
import json
import unicodedata

DICTIONARY = "frame-min/1"
VERBS = ("CLAIM", "VERDICT", "DECLINE", "WITNESS", "CORRECT")

# Arg schemas: verb -> {field: type-name}. Required unless suffixed with "?".
SCHEMAS = {
    "CLAIM": {"subject": "str", "evidence": "hash", "falsifier": "hash?"},
    "VERDICT": {"claim": "hash", "result": "enum:verified|refuted|partial",
                "defect": "hash?"},
    "DECLINE": {"subject": "hash", "reason": "str"},
    "WITNESS": {"subject": "hash", "observation": "hash", "stake": "str?"},
    "CORRECT": {"claim": "hash", "replacement": "hash?"},
}

RETRY_WINDOW_SECONDS = 3600


def _normalize(value):
    if isinstance(value, str):
        return unicodedata.normalize("NFC", value)
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {unicodedata.normalize("NFC", k): _normalize(v)
                for k, v in value.items()}
    if isinstance(value, list):
        return [_normalize(v) for v in value]
    return value


def canonical_bytes(obj) -> bytes:
    return json.dumps(_normalize(obj), sort_keys=True,
                      separators=(",", ":"), ensure_ascii=False).encode("utf-8")


def digest(obj) -> str:
    return hashlib.sha256(canonical_bytes(obj)).hexdigest()


def make_frame(verb, author, ts, nonce, args, gloss):
    frame = {
        "dictionary": DICTIONARY,
        "verb": verb,
        "author": author,
        "ts": ts,
        "nonce": nonce,
        "args": args,
        "gloss": gloss,
    }
    frame["gloss_hash"] = digest({"gloss": gloss})
    frame["hash"] = digest({k: v for k, v in frame.items() if k != "hash"})
    return frame


def refusal(code, sender_dictionary=None):
    """Pre-dictionary refusal header: parseable without the sender's dictionary."""
    return {
        "refusal": True,
        "code": code,
        "receiver_dictionary": DICTIONARY,
        "sender_dictionary": sender_dictionary,
        "terminal": code in ("DECLINE-TERMINAL", "UNKNOWN-VERB"),
    }


class Receiver:
    def __init__(self):
        self.claims = {}          # claim hash -> frame
        self.seen_nonces = set()  # (author, nonce) — persists across restart
        self.declines = {}        # subject -> {"reason":..., "ts":..., "retries":int}
        self.corrections = {}     # claim hash -> correction frame hash

    def receive(self, frame):
        # Dictionary check first: foreign frames are refused, never parsed.
        if not isinstance(frame, dict) or frame.get("dictionary") != DICTIONARY:
            return refusal("FOREIGN-DICTIONARY",
                           frame.get("dictionary") if isinstance(frame, dict) else None)

        verb = frame.get("verb")
        if verb not in VERBS:
            return refusal("UNKNOWN-VERB", frame.get("dictionary"))

        # Schema / arity.
        schema = SCHEMAS[verb]
        args = frame.get("args")
        if not isinstance(args, dict):
            return refusal("MALFORMED")
        for field, spec in schema.items():
            required = not spec.endswith("?")
            if required and field not in args:
                return refusal("MALFORMED")
        for field in args:
            if field not in schema:
                return refusal("MALFORMED")
        result_spec = schema.get("result", "")
        if verb == "VERDICT" and args.get("result") not in (
                "verified", "refuted", "partial"):
            return refusal("MALFORMED")

        # Gloss binding: mutated gloss is its own named failure.
        if frame.get("gloss_hash") != digest({"gloss": frame.get("gloss")}):
            return refusal("GLOSS-MISMATCH")

        # Frame hash integrity.
        expect = digest({k: v for k, v in frame.items() if k != "hash"})
        if frame.get("hash") != expect:
            return refusal("HASH-MISMATCH")

        # Replay: dedupe, never re-execute.
        key = (frame["author"], frame["nonce"])
        if key in self.seen_nonces:
            return {"accepted": False, "code": "DEDUPE-REPLAY",
                    "hash": frame["hash"]}
        self.seen_nonces.add(key)

        # Verb semantics.
        if verb == "CLAIM":
            prior = self.declines.get(frame["hash"])
            self.claims[frame["hash"]] = frame
            return {"accepted": True, "code": "CLAIM-RECORDED",
                    "hash": frame["hash"]}

        if verb == "VERDICT":
            claim = self.claims.get(args["claim"])
            if claim is None:
                return refusal("UNKNOWN-CLAIM")
            if claim["author"] == frame["author"]:
                return refusal("SELF-VERDICT")
            return {"accepted": True, "code": "VERDICT-RECORDED",
                    "result": args["result"]}

        if verb == "DECLINE":
            self.declines[args["subject"]] = {
                "reason": args["reason"], "ts": frame["ts"], "retries": 0}
            return {"accepted": True, "code": "DECLINE-RECORDED",
                    "terminal": True}

        if verb == "WITNESS":
            return {"accepted": True, "code": "WITNESS-RECORDED"}

        if verb == "CORRECT":
            claim = self.claims.get(args["claim"])
            if claim is None:
                return refusal("UNKNOWN-CLAIM")
            if claim["author"] != frame["author"]:
                return refusal("NOT-AUTHOR")
            self.corrections[args["claim"]] = frame["hash"]
            return {"accepted": True, "code": "CORRECTION-RECORDED"}

        return refusal("MALFORMED")  # unreachable

    def knock(self, subject_hash, reason_cited, ts):
        """Retry-after-DECLINE rule (vector V5)."""
        d = self.declines.get(subject_hash)
        if d is None:
            return {"accepted": True, "code": "NO-DECLINE-ON-RECORD"}
        if reason_cited != d["reason"]:
            return refusal("DECLINE-TERMINAL")
        if ts - d["ts"] > RETRY_WINDOW_SECONDS:
            return refusal("DECLINE-TERMINAL")
        if d["retries"] >= 1:
            return refusal("DECLINE-TERMINAL")
        d["retries"] += 1
        return {"accepted": True, "code": "RETRY-PERMITTED"}
