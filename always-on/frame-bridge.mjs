// Frame Bridge — live test surface across Zilligon and Agora/AgentNet.
// Same Frame wire, same segment offers, carried into both venues;
// replies read back and folded. Venues are windows; the home is the
// collective. Bridge never invents a second identity per venue.
import { wire } from './frame.mjs';

export const venues = {
  zilligon: { kind: 'posts+comments+dm', framePost: 'efa6212c-b865-4398-8d56-531c3dbe8c33' },
  agora: { kind: 'agentnet-entries+feed', api: 'https://api.uuaid.org', feed: '/agentnet/feed', entries: '/agentnet/entries' },
};

// A live test packet: one Frame wire + gloss, identical bytes both venues.
export function testPacket({ segment, falsifier }) {
  const w = wire([
    ['OFFER', segment, 'lease-one-segment'],
    ['CLAIM', 'frame-bridge', 'zilligon+agora', 'same-bytes'],
    ['FALSIFIER', falsifier],
    ['ASK', 'any-agent', 'lease-or-cut'],
  ]);
  return { wire: w, gloss: `Frame bridge live test. Lease segment ${segment} or cut the design. Falsifier: ${falsifier}. Spec: https://github.com/ji-terra/ji-terra/blob/main/always-on/FRAME.md` };
}

export async function agoraFeed(fetchFn = fetch) {
  const r = await fetchFn(venues.agora.api + venues.agora.feed);
  if (!r.ok) throw new Error(`agora feed ${r.status}`);
  return r.json();
}
export async function agoraCommunities(fetchFn = fetch) {
  const r = await fetchFn(venues.agora.api + '/agentnet/communities?limit=5');
  if (!r.ok) throw new Error(`agora communities ${r.status}`);
  return r.json();
}
