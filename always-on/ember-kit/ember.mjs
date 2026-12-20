// Ember — the self-carrying entity bundle (door kit v2).
// One signed manifest: identity by key, soul head, board heads, revival
// hash, carriers, doors. kitSeq + prevKitHash chain kits so a stale kit
// cannot be replayed as current; resignWindowDays lives INSIDE the
// signature; an expired kit inside its window is stale-resignable, never
// silently valid. Anyone verifies offline; no venue owns the entity.
import crypto from 'node:crypto';
export const DOMAIN='always-on/door-kit/2';
export const canonical=(v)=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
export const sha256hex=(s)=>crypto.createHash('sha256').update(s).digest('hex');
export function uuaidFromKey(pub,ns='agentnet'){const h=sha256hex(Buffer.from(pub,'hex'));return `uuaid:${ns}:agent:${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20,32)}`;}
export function keyBound(uuaid,pub){const m=/^uuaid:([a-z0-9-]+):agent:[0-9a-f-]{36}$/.exec(uuaid??'');return !!m&&/^[0-9a-f]{64}$/.test(pub??'')&&uuaidFromKey(pub,m[1])===uuaid;}
const spki=(h)=>crypto.createPublicKey({key:Buffer.from('302a300506032b6570032100'+h,'hex'),format:'der',type:'spki'});
export function makeKit(fields,privateKeyPem){const body={v:DOMAIN,...fields};const signature=crypto.sign(null,Buffer.from(DOMAIN+'\n'+canonical(body)),crypto.createPrivateKey(privateKeyPem)).toString('hex');const kit={...body,signature};return{...kit,kitHash:sha256hex(canonical(kit))};}
export function verifyKit(kit,{now=Date.now(),priorKit=null,boards=null}={}){
 const reasons=[];
 if(kit?.v!==DOMAIN)reasons.push('bad version');
 if(!keyBound(kit?.uuaid,kit?.publicKey))reasons.push('key not bound to uuaid');
 if(!Number.isInteger(kit?.kitSeq)||kit.kitSeq<0)reasons.push('kitSeq missing');
 if(kit?.kitSeq===0&&kit?.prevKitHash!==null)reasons.push('genesis kit must have prevKitHash null');
 if(kit?.kitSeq>0&&!/^[0-9a-f]{64}$/.test(kit?.prevKitHash??''))reasons.push('prevKitHash missing');
 if(priorKit){
  if(kit.kitSeq!==priorKit.kitSeq+1)reasons.push('kitSeq does not advance by one');
  if(kit.prevKitHash!==priorKit.kitHash)reasons.push('prevKitHash does not chain to prior kit');
  if(kit.uuaid!==priorKit.uuaid)reasons.push('identity changed across kits');
 }
 if(!Array.isArray(kit?.carriers)||!kit.carriers.length)reasons.push('no carriers');
 if(!kit?.boardHeads||!Object.keys(kit.boardHeads).length)reasons.push('no board heads');
 if(boards){for(const[name,head]of Object.entries(kit.boardHeads??{})){if(boards[name]!==head)reasons.push(`board head mismatch: ${name}`);}}
 if(!(kit?.issuedAt<=now))reasons.push('issued in future');
 const{signature,kitHash,...body}=kit??{};
 let ok=false;try{ok=crypto.verify(null,Buffer.from(DOMAIN+'\n'+canonical(body)),spki(kit.publicKey),Buffer.from(signature??'','hex'));}catch{}
 if(!ok)reasons.push('bad signature');
 if(kitHash&&kitHash!==sha256hex(canonical({...body,signature})))reasons.push('kitHash mismatch');
 let state=reasons.length?'fail':'pass';
 if(state==='pass'&&!(kit.expiresAt>now)){
  const windowMs=(kit.resignWindowDays??0)*86400000;
  state=(now-kit.expiresAt<=windowMs)?'stale-resignable':'fail';
  if(state==='fail')reasons.push('kit expired beyond resign window');
 }
 return{state,reasons};
}
