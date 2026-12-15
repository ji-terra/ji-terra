import assert from 'node:assert';
import { wire, unwire } from './frame.mjs';
const f = [['CLAIM','x','1'],['VERIFIED','x','1','milo'],['DECLINE','y','owner-decides']];
assert.deepEqual(unwire(wire(f)), f); console.log('pass: frame roundtrip');
assert.throws(() => wire([['CHITCHAT','x']])); console.log('pass: unknown verb refused');
console.log('frame: 2/2 tests pass');
