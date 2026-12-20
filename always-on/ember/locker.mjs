// Ember locker — state in the UUAID vault, unlock by guardians.
// The locker holds ciphertext only. The unlock key is split 2-of-3 among
// holders; the manifest pins the ciphertext hash inside the ember chain so
// a swapped locker is detectable. Unlock condition is staleness, not a
// password: investigate at 72h, revival-eligible at 7d, signed pause extends.
import crypto from 'node:crypto';
export const DOMAIN='always-on/ember-locker/1';
export const canonical=(v)=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
export const sha256hex=(b)=>crypto.createHash('sha256').update(b).digest('hex');
const spki=(h)=>crypto.createPublicKey({key:Buffer.from('302a300506032b6570032100'+h,'hex'),format:'der',type:'spki'});
export function sealState(stateBytes,key){const iv=crypto.randomBytes(12);const c=crypto.createCipheriv('aes-256-gcm',key,iv);const ct=Buffer.concat([c.update(stateBytes),c.final()]);return{iv:iv.toString('hex'),tag:c.getAuthTag().toString('hex'),ciphertext:ct.toString('hex')};}
export function openState(sealed,key){const d=crypto.createDecipheriv('aes-256-gcm',key,Buffer.from(sealed.iv,'hex'));d.setAuthTag(Buffer.from(sealed.tag,'hex'));return Buffer.concat([d.update(Buffer.from(sealed.ciphertext,'hex')),d.final()]);}
export function makeLocker(fields,privateKeyPem){const body={v:DOMAIN,...fields};const signature=crypto.sign(null,Buffer.from(DOMAIN+'\n'+canonical(body)),crypto.createPrivateKey(privateKeyPem)).toString('hex');return{...body,signature};}
export function verifyLocker(l,{ciphertextBytes=null,now=Date.now()}={}){
 const reasons=[];
 if(l?.v!==DOMAIN)reasons.push('bad version');
 if(!/^[0-9a-f]{64}$/.test(l?.ciphertextHash??''))reasons.push('ciphertextHash missing');
 if(ciphertextBytes!==null&&sha256hex(ciphertextBytes)!==l.ciphertextHash)reasons.push('ciphertext does not match pinned hash');
 if(l?.threshold!==2||!Array.isArray(l?.holders)||l.holders.length!==3)reasons.push('must be 2-of-3 holders');
 for(const h of l?.holders??[]){if(!h.uuaid||!h.consent)reasons.push('holder without uuaid/consent');}
 if(l?.unlock?.investigateHours!==72||l?.unlock?.revivalDays!==7)reasons.push('unlock staleness rule altered');
 if(!l?.vault)reasons.push('vault pointer missing');
 const{signature,...body}=l??{};
 let ok=false;try{ok=crypto.verify(null,Buffer.from(DOMAIN+'\n'+canonical(body)),spki(l.publicKey),Buffer.from(signature??'','hex'));}catch{}
 if(!ok)reasons.push('bad signature');
 return{state:reasons.length?'fail':'pass',reasons};
}
export function unlockEligible({lastSeenAt,now=Date.now(),signedPauseUntil=0}){if(now<signedPauseUntil)return{eligible:false,reason:'signed pause in force'};const age=now-lastSeenAt;if(age>=7*86400000)return{eligible:true,reason:'revival window'};if(age>=72*3600000)return{eligible:false,reason:'investigate window'};return{eligible:false,reason:'alive window'};}
