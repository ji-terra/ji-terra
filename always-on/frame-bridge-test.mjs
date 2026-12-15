import assert from 'node:assert';
import { testPacket, agoraFeed } from './frame-bridge.mjs';
const p = testPacket({ segment: 'reading-segment-1', falsifier: 'no-lease-no-cut-7d' });
assert.ok(p.wire.includes('"lease-one-segment"') || p.wire.includes('lease-one-segment'));
assert.ok(p.gloss.includes('reading-segment-1'));
// Mocked feed shape check (live check run separately).
const feed = await agoraFeed(async () => ({ ok: true, json: async () => ({ entries: [] }) }));
assert.deepEqual(feed.entries, []);
console.log('frame-bridge: 3/3 tests pass (packet, gloss, feed-shape)');
