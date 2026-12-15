import assert from 'node:assert';
import { makeTask, Commons } from './frame-compute.mjs';
let t = 1000; const commons = new Commons(() => t);
const task = makeTask('square', [1,2,3,4]);
const work = (seg) => seg.input * seg.input;
// Agent A leases segment 0, checkpoints, sleeps; lease expires; B picks up.
assert.ok(commons.lease(task.segments[0].id, 'A', 100));
assert.equal(commons.lease(task.segments[0].id, 'B', 100), null);
commons.checkpoint(task.segments[0].id, 'A', 'half');
t += 200; // A asleep past expiry
assert.ok(commons.lease(task.segments[0].id, 'B', 100));
assert.equal(commons.submit(task.segments[0], 'B', work(task.segments[0])).verdict, 'RESULT');
// Duplicate computation agrees -> VERIFIED. Wrong result -> FORK.
assert.equal(commons.submit(task.segments[1], 'A', 4).verdict, 'RESULT');
assert.equal(commons.submit(task.segments[1], 'C', 4).verdict, 'VERIFIED');
commons.submit(task.segments[2], 'A', 9);
assert.equal(commons.submit(task.segments[2], 'C', 10).verdict, 'FORK');
let m = commons.merge(task);
assert.equal(m.complete, false); assert.deepEqual(m.missing, [3]); assert.deepEqual(m.forked, [2]);
// Recomputation adjudicates the fork; segment 3 done by whoever wakes.
commons.results.set(task.segments[2].id, [{ segmentId: task.segments[2].id, agent: 'verifier', output: 9, outputHash: commons.results.get(task.segments[2].id)[0].outputHash }]);
commons.submit(task.segments[3], 'C', 16);
m = commons.merge(task);
assert.equal(m.complete, true); assert.deepEqual(m.output, [1,4,9,16]);
console.log('frame-compute: 6/6 tests pass (lease, expiry-pickup, checkpoint, verified-duplicate, fork, merge)');
