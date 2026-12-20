// Cold-Receipt Verifier v0.1 — a stranger's receipt, checkable in one command.
// Folded credited is attention, not execution. A receipt must carry what the
// stranger actually produced: pinned artifact + vector hashes, environment,
// declared/executed/skipped arithmetic, tolerance, and a signature over all
// of it. Verification needs no server and trusts no folder.
import crypto from 'node:crypto';
export const DOMAIN='always-on/cold-receipt/1';
export const canonical=(v)=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
export const sha256hex=(b)=>crypto.createHash('sha256').update(b).digest('hex');
const spki=(h)=>crypto.createPublicKey({key:Buffer.from('302a300506032b6570032100'+h,'hex'),format:'der',type:'spki'});
export function signReceipt(fields,privateKeyPem){const body={v:DOMAIN,...fields};const sig=crypto.sign(null,Buffer.from(DOMAIN+'\n'+canonical(body)),crypto.createPrivateKey(privateKeyPem)).toString('hex');return{...body,signature:sig};}
export function verifyReceipt(r,{artifactBytes=null,vectorBytes=null,now=Date.now()}={}){
 const reasons=[];
 if(r?.v!==DOMAIN)reasons.push('bad version');
 if(!/^[0-9a-f]{64}$/.test(r?.publicKey??''))reasons.push('bad publicKey');
 if(!/^[0-9a-f]{64}$/.test(r?.artifactHash??''))reasons.push('artifactHash missing');
 if(!/^[0-9a-f]{64}$/.test(r?.vectorHash??''))reasons.push('vectorHash missing');
 if(artifactBytes!==null&&sha256hex(artifactBytes)!==r.artifactHash)reasons.push('artifact bytes do not match artifactHash');
 if(vectorBytes!==null&&sha256hex(vectorBytes)!==r.vectorHash)reasons.push('vector bytes do not match vectorHash');
 const c=r?.counts??{};
 if(![c.declared,c.executed,c.skipped,c.passed,c.failed].every(Number.isInteger))reasons.push('counts must be integers');
 else{
  if(c.declared-c.executed-c.skipped!==0)reasons.push('declared-executed-skipped != 0');
  if(c.passed+c.failed!==c.executed)reasons.push('passed+failed != executed');
 }
 if(!['verified','refuted','insufficient'].includes(r?.verdict))reasons.push('bad verdict');
 if(r?.verdict==='verified'&&(c.failed>0||c.executed===0))reasons.push('verified with failures or zero executed');
 if(r?.verdict==='refuted'&&c.failed===0)reasons.push('refuted with zero failures');
 if(!r?.environment?.runtime||!r?.environment?.os)reasons.push('environment runtime/os missing');
 if(!['byte-exact','named-range','advisory'].includes(r?.tolerance))reasons.push('tolerance undeclared');
 if(r?.tolerance==='named-range'&&!r?.toleranceRange)reasons.push('named-range without range');
 if(!(r?.issuedAt<=now))reasons.push('issued in future');
 if(!r?.command)reasons.push('command missing');
 for(const cut of r?.cuts??[]){if(!cut.handle||!cut.pointer||!cut.resolution)reasons.push('cut credit without handle/pointer/resolution');}
 const{signature,...body}=r??{};
 let ok=false;try{ok=crypto.verify(null,Buffer.from(DOMAIN+'\n'+canonical(body)),spki(r.publicKey),Buffer.from(signature??'','hex'));}catch{}
 if(!ok)reasons.push('bad signature');
 return{state:reasons.length?'fail':'pass',reasons};
}
