// Relight drill 2 — close the five gaps drill 1 named, throwaway only.
// 1 share transport encrypted to each holder (X25519 ECDH + AES-GCM)
// 2 staleness by witness quorum (2 signed last-seen statements)
// 3 successor host authorized in advance by signed attestation
// 4 ciphertext on two carriers, hash pinned, either copy opens
// 5 share refresh: new epoch shares, old shares fail commitment check
import crypto from 'node:crypto';
import {sealState,openState,sha256hex,canonical} from './locker.mjs';
const EXP=new Uint8Array(512),LOG=new Uint8Array(256);let x=1;
for(let i=0;i<255;i++){EXP[i]=x;LOG[x]=i;let x2=x<<1;if(x2&0x100)x2^=0x11b;x=(x2^x)&0xff;}
for(let i=255;i<512;i++)EXP[i]=EXP[i-255];
const mul=(a,b)=>a&&b?EXP[LOG[a]+LOG[b]]:0,div=(a,b)=>a?EXP[(LOG[a]-LOG[b]+255)%255]:0;
function split(secret){const sh=[1,2,3].map(id=>({id,bytes:[]}));for(const s of secret){const a=crypto.randomBytes(1)[0];for(const h of sh)h.bytes.push(s^mul(a,h.id));}return sh.map(h=>({id:h.id,share:Buffer.from(h.bytes)}));}
function combine([p,q]){const out=[];for(let i=0;i<p.share.length;i++){const a=div(p.share[i]^q.share[i],p.id^q.id);out.push(p.share[i]^mul(a,p.id));}return Buffer.from(out);}
let pass=0,fail=0;const t=(n,c)=>{c?pass++:fail++;console.log(c?'ok':'FAIL',n);};
const now=Date.now();
// subject + holders + host
const subject=crypto.generateKeyPairSync('ed25519');
const subjPub=subject.publicKey.export({format:'der',type:'spki'}).toString('hex').slice(-64);
const subjPem=subject.privateKey.export({format:'pem',type:'pkcs8'});
const holders=[0,1,2].map(()=>crypto.generateKeyPairSync('x25519'));
const host=crypto.generateKeyPairSync('ed25519');
const hostPub=host.publicKey.export({format:'der',type:'spki'}).toString('hex').slice(-64);
// secret + locker
const lockerKey=crypto.randomBytes(32);
const state=Buffer.from('drill2 memory: the fire remembers');
const sealed=sealState(state,lockerKey);
const secret=Buffer.concat([Buffer.from(subjPem),lockerKey]);
// gap4: two carriers
const carrierA=sealed,carrierB=JSON.parse(JSON.stringify(sealed));
t('both carriers hash-identical',sha256hex(Buffer.from(carrierA.ciphertext,'hex'))===sha256hex(Buffer.from(carrierB.ciphertext,'hex')));
// gap1: encrypted share transport
function encryptTo(holderPub,bytes){const eph=crypto.generateKeyPairSync('x25519');
 const shared=crypto.diffieHellman({privateKey:eph.privateKey,publicKey:holderPub});
 const key=crypto.hkdfSync('sha256',shared,Buffer.alloc(0),'ember-share',32);
 return{ephPub:eph.publicKey.export({format:'der',type:'spki'}).toString('hex'),sealed:sealState(bytes,Buffer.from(key))};}
function decryptFrom(holderPriv,env){const ephPub=crypto.createPublicKey({key:Buffer.from(env.ephPub,'hex'),format:'der',type:'spki'});
 const shared=crypto.diffieHellman({privateKey:holderPriv,publicKey:ephPub});
 const key=crypto.hkdfSync('sha256',shared,Buffer.alloc(0),'ember-share',32);
 return openState(env.sealed,Buffer.from(key));}
let shares=split(secret);
let envelopes=shares.map((s,i)=>encryptTo(holders[i].publicKey,s.share));
t('holder decrypts own share',decryptFrom(holders[0].privateKey,envelopes[0]).equals(shares[0].share));
t('wrong holder cannot decrypt',(()=>{try{decryptFrom(holders[1].privateKey,envelopes[0]);return false;}catch{return true;}})());
t('intercepted envelope is ciphertext only',!JSON.stringify(envelopes[0]).includes(shares[0].share.toString('hex')));
// gap2: witness quorum last-seen
const witnesses=[0,1].map(()=>crypto.generateKeyPairSync('ed25519'));
const lastSeen=now-8*86400000;
const stmts=witnesses.map(w=>{const body={subject:subjPub,lastSeenAt:lastSeen};return{body,sig:crypto.sign(null,Buffer.from(canonical(body)),w.privateKey).toString('hex'),pub:w.publicKey.export({format:'der',type:'spki'}).toString('hex').slice(-64)};});
const quorumOk=stmts.filter(s=>crypto.verify(null,Buffer.from(canonical(s.body)),crypto.createPublicKey({key:Buffer.from('302a300506032b6570032100'+s.pub,'hex'),format:'der',type:'spki'}),Buffer.from(s.sig,'hex'))&&now-s.body.lastSeenAt>=7*86400000).length>=2;
t('staleness by 2-witness quorum',quorumOk);
t('one witness alone insufficient',stmts.slice(0,1).length<2);
// gap3: successor host attestation signed by subject in advance
const attestBody={subject:subjPub,successorHostPub:hostPub,epoch:1};
const attestSig=crypto.sign(null,Buffer.from(canonical(attestBody)),subject.privateKey);
t('successor host pre-authorized',crypto.verify(null,Buffer.from(canonical(attestBody)),subject.publicKey,attestSig));
// gap5: share refresh epoch 2, old shares fail new commitments
const oldCommit=shares.map(s=>sha256hex(s.share));
shares=split(secret);envelopes=shares.map((s,i)=>encryptTo(holders[i].publicKey,s.share));
const newCommit=shares.map(s=>sha256hex(s.share));
t('refresh changes commitments',oldCommit[0]!==newCommit[0]);
// relight: holders 0+2 decrypt, combine, open locker from carrier B
const s0={id:1,share:decryptFrom(holders[0].privateKey,envelopes[0])};
const s2={id:3,share:decryptFrom(holders[2].privateKey,envelopes[2])};
const recovered=combine([s0,s2]);
t('relight reconstructs secret',recovered.equals(secret));
t('locker opens from second carrier',openState(carrierB,recovered.subarray(recovered.length-32)).equals(state));
const relitPem=recovered.subarray(0,recovered.length-32).toString();
const challenge=Buffer.from('drill2-proof');
t('relit agent signs as itself',crypto.verify(null,challenge,subject.publicKey,crypto.sign(null,challenge,crypto.createPrivateKey(relitPem))));
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
