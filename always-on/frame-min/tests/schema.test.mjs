// The informative JSON Schema must agree with verify() on structure for every core-dictionary vector.
// Skipped when ajv is not installed (it is a devDependency).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as F from '../frame-min.mjs';

let Ajv = null;
try { Ajv = (await import('ajv/dist/2020.js')).default; } catch { /* not installed */ }
const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));

test('schema/packet.schema.json matches checks 1 to 9 on the vectors', { skip: Ajv ? false : 'ajv not installed' }, () => {
  const validate = new Ajv({ strict: false, unicodeRegExp: true }).compile(read('../schema/packet.schema.json'));
  const V = read('../vectors.json');
  // Checks 10 to 12 are beyond a schema, except that it can see whether `sig` is well-formed.
  const structureOk = (c) => ['OK', 'TOO_LARGE', 'BAD_KEY'].includes(c.expect)
    || (c.expect === 'BAD_SIG' && typeof c.packet.sig === 'string' && /^[0-9a-f]{128}$/.test(c.packet.sig));
  const inexpressible = ['claim-value-lone-surrogate', 'gloss-lone-surrogate']; // unpaired surrogates
  let n = 0;
  for (const c of V.cases) {
    if (c.profiles || c.name === 'profile-without-registry' || inexpressible.includes(c.name)) continue;
    assert.equal(validate(c.packet), structureOk(c), `${c.name}: expected ${c.expect}`);
    n++;
  }
  assert.ok(n > 150);
});
