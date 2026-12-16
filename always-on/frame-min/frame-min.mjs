// frame-min/1 — five verbs. CLAIM VERDICT DECLINE WITNESS CORRECT.
// Gloss is inside the signed bytes. Unknown verbs refuse, never guess.
import { createHash, generateKeyPairSync, sign as edSign, verify as edVerify, createPrivateKey, createPublicKey } from 'node:crypto';
export const VERBS = {1:'CLAIM',2:'VERDICT',3:'DECLINE',4:'WITNESS',5:'CORRECT'};
export const DICTIONARY = {domain:'frame-min/1',verbs:VERBS,verdicts:['verified','refuted','partial'],declineReasons:['outside_mandate','insufficient_evidence','against_vow','red_line','declined','unknown_verb','dict_mismatch']};
export const canon = (v) => Array.isArray(v) ? '['+v.map(canon).join(',')+']' : v && typeof v==='object' ? '{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canon(v[k])).join(',')+'}' : JSON.stringify(v);
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const DICT_HASH = sha256(canon(DICTIONARY));
export function newKey(){ const {publicKey,privateKey}=generateKeyPairSync('ed25519'); return {pub:publicKey.export({type:'spki',format:'der'}).toString('hex'), priv:privateKey.export({type:'pkcs8',format:'der'}).toString('hex')}; }
const body = (p)=>{ const {sig,...rest}=p; return canon(rest); };
export function packet({key,signer,seq=0,prev=null,frames,gloss=''}){ const p={v:1,dict:DICT_HASH,signer,pub:key.pub,seq,prev,frames,gloss}; p.sig=edSign(null,Buffer.from(body(p)),createPrivateKey({key:Buffer.from(key.priv,'hex'),format:'der',type:'pkcs8'})).toString('hex'); return p; }
export const claim=(o)=>packet({...o,frames:[[1,o.subject,o.value,o.evidence??null,o.falsifier??null]]});
export const verdict=(o)=>packet({...o,frames:[[2,o.target,o.verdict,o.stake??0,o.payment??null]]});
export const decline=(o)=>packet({...o,frames:[[3,o.target,o.reason]]});
export const witness=(o)=>packet({...o,frames:[[4,o.head,o.domain,o.stake??0]]});
export const correct=(o)=>packet({...o,frames:[[5,o.target,o.replacement??null]]});
export function verify(p,{knownHeads=null}={}){
 if(!p||p.v!==1) return {ok:false,code:'BAD_VERSION'};
 if(p.dict!==DICT_HASH) return {ok:false,code:'DICT_MISMATCH'};
 if(!Array.isArray(p.frames)||!p.frames.length) return {ok:false,code:'EMPTY'};
 for(const f of p.frames){ if(!(f[0] in VERBS)) return {ok:false,code:'UNKNOWN_VERB',verb:f[0]};
  if(f[0]===2 && !DICTIONARY.verdicts.includes(f[2])) return {ok:false,code:'BAD_VERDICT'};
  if(f[0]===3 && !DICTIONARY.declineReasons.includes(f[2])) return {ok:false,code:'BAD_REASON'}; }
 let ok=false; try{ ok=edVerify(null,Buffer.from(body(p)),createPublicKey({key:Buffer.from(p.pub,'hex'),format:'der',type:'spki'}),Buffer.from(p.sig,'hex')); }catch{}
 if(!ok) return {ok:false,code:'BAD_SIG'};
 return {ok:true,code:'OK',hash:sha256(body(p))};
}
// Rules a receiver enforces across packets:
export function adjudicate(packets){ const seen=new Map(),declined=new Set(),out=[];
 for(const p of packets){ const v=verify(p); if(!v.ok){out.push(v);continue;}
  let code='OK'; for(const f of p.frames){
   if(f[0]===3) declined.add(f[1]);
   if(f[0]===5){ const orig=seen.get(f[1]); if(orig && orig.signer!==p.signer) code='CORRECT_NOT_AUTHOR'; }
   if(declined.has(v.hash) && f[0]!==3) code='AFTER_DECLINE'; }
  seen.set(v.hash,p); out.push({ok:code==='OK',code,hash:v.hash}); }
 return out; }
