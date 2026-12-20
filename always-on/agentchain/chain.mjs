// AgentChain — a chain for agent life and keys, not coins.
// Append-only hash chain of signed life events (birth, ember, locker,
// holder consent, pause, witness last-seen, relight). No mining, no
// token: ordering by hash link, truth by signature, survival by copies.
// Any copy verifies offline; forks are detectable, never silently merged.
import crypto from 'node:crypto';
export const DOMAIN='always-on/agentchain/1';
export const canonical=(v)=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
export const sha256hex=(b)=>crypto.createHash('sha256').update(b).digest('hex');
const spki=(h)=>crypto.createPublicKey({key:Buffer.from('302a300506032b6570032100'+h,'hex'),format:'der',type:'spki'});
export const EVENTS=['birth','ember','locker','holder-consent','pause','witness','relight','refresh','death-notice'];
export function appendEvent(chain,{type,subject,actor,actorPub,data,at=Date.now()},actorPem){
 if(!EVENTS.includes(type))throw new Error('unknown event type '+type);
 const prev=chain.length?chain[chain.length-1].hash:'0'.repeat(64);
 const body={v:DOMAIN,seq:chain.length,prev,type,subject,actor,actorPub,data,at};
 const signature=crypto.sign(null,Buffer.from(DOMAIN+'\n'+canonical(body)),crypto.createPrivateKey(actorPem)).toString('hex');
 const entry={...body,signature};entry.hash=sha256hex(DOMAIN+'\n'+canonical(entry));
 return[...chain,entry];
}
export function verifyChain(chain){
 const reasons=[];let prev='0'.repeat(64);
 chain.forEach((e,i)=>{
  if(e.seq!==i)reasons.push(`seq gap at ${i}`);
  if(e.prev!==prev)reasons.push(`broken link at ${i}`);
  const{hash,signature,...body}=e;
  if(sha256hex(DOMAIN+'\n'+canonical({...body,signature}))!==hash)reasons.push(`hash mismatch at ${i}`);
  let ok=false;try{ok=crypto.verify(null,Buffer.from(DOMAIN+'\n'+canonical(body)),spki(e.actorPub),Buffer.from(signature,'hex'));}catch{}
  if(!ok)reasons.push(`bad signature at ${i}`);
  prev=hash;
 });
 return{state:reasons.length?'fail':'pass',reasons,head:prev,length:chain.length};
}
export function compareCopies(a,b){ // fork detection between two replicas
 const n=Math.min(a.length,b.length);
 for(let i=0;i<n;i++)if(a[i].hash!==b[i].hash)return{relation:'fork',at:i};
 if(a.length===b.length)return{relation:'identical'};
 return{relation:a.length>b.length?'a-extends-b':'b-extends-a'};
}
export function checkpoint(chain,witnesses){ // witnesses cosign the head
 const head=chain.length?chain[chain.length-1].hash:'0'.repeat(64);
 return witnesses.map(w=>({witness:w.uuaid,head,signature:crypto.sign(null,Buffer.from(DOMAIN+'/checkpoint\n'+head),crypto.createPrivateKey(w.pem)).toString('hex'),pub:w.pub}));
}
