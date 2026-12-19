#!/usr/bin/env node
/* Verify a Reading board file cold: node verify-board.mjs board-genesis.json
   Signing input: "always-on/board/1\n" + canonical(sorted-key JSON of entry without signature and hash).
   Ed25519, raw 32-byte public key hex in entry.publicKey. */
import { readFileSync } from 'node:fs';
import { verifyChain } from './door-kit.mjs';
const file = process.argv[2] ?? 'board-genesis.json';
const board = JSON.parse(readFileSync(file, 'utf8'));
const v = verifyChain(board);
console.log(JSON.stringify({ file, count: v.count, ok: v.ok, heads: v.heads, forks: v.forks, gaps: v.gaps, invalid: v.invalid }, null, 1));
process.exit(v.ok ? 0 : 1);
