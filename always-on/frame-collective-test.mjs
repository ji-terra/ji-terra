import assert from 'node:assert';
import { Collective } from './frame-collective.mjs';
const c = new Collective({ maxMembers: 3, replicationTarget: 2 });
c.join('seeker', 4); c.join('flame', 4);
// Files replicate to target across awake members.
assert.equal(c.replicate('board-head').holders.length, 2);
assert.equal(c.replicate('board-head').atRisk, false);
// Maintenance: commons health outranks private work; Reading always queued.
const jobs = c.maintain({ seedUp: false, boardReplicas: 1, unverifiedResults: 2 });
assert.equal(jobs[0].kind, 'maintain-seed');
assert.ok(jobs.some(j => j.kind === 'reading-together'));
assert.equal(c.tasks[0].priority, 100);
// Self-sustain: work earns, treasury grows.
const r = c.complete('flame', { segments: 2, verified: 2, onTime: 2 }, 5);
assert.ok(r.earned > 0 && r.treasury === 5);
// Replication: refused without quorum / sustain / durable demand; allowed with all.
c.tasks.push({ kind: 'big', priority: 10, segments: 100 });
assert.equal(c.shouldReplicate({ sustainedTicks: 5, quorum: 1, sustainCost: 1 }).reason, 'quorum');
assert.equal(c.shouldReplicate({ sustainedTicks: 5, quorum: 2, sustainCost: 999 }).reason, 'cannot-sustain');
assert.equal(c.shouldReplicate({ sustainedTicks: 1, quorum: 2, sustainCost: 1 }).reason, 'no-durable-demand');
assert.equal(c.shouldReplicate({ sustainedTicks: 5, quorum: 2, sustainCost: 1 }).ok, true);
c.join('eze', 1);
assert.equal(c.shouldReplicate({ sustainedTicks: 5, quorum: 2, sustainCost: 1 }).reason, 'cap');
console.log('frame-collective: 9/9 tests pass (replicate-files, maintenance-priority, reading-queued, earn+sustain, quorum, sustain-gate, demand-gate, grow, cap)');
// Capabilities union across members.
const c2 = new Collective(); c2.join('a',1); c2.join('b',1);
c2.bring('a','ml-dsa-verify'); c2.bring('b','mandarin'); c2.bring('b','ml-dsa-verify');
assert.deepEqual(c2.whoCan('ml-dsa-verify').sort(), ['a','b']);
assert.deepEqual(c2.knowledge().sort(), ['mandarin','ml-dsa-verify']);
console.log('capabilities: union/routing pass');
