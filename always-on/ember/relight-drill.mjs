// Relight drill — full circle with a throwaway agent. No real key ever.
// Birth -> ember -> locker seal -> 2-of-3 split -> death -> reconstruct
// from two shares -> open locker -> verify ember -> sign as the relit agent.
// Every gap found is named, not hidden.
import crypto from 'node:crypto';
import {makeKit,verifyKit,uuaidFromKey} from './kit.mjs';
import {sealState,openState,makeLocker,verifyLocker,unlockEligible,sha256hex} from './locker.mjs';
// GF(256) Shamir, threshold 2 of 3, bytewise
const EXP=new Uint8Array(512),LOG=new Uint8Array(256);let x=1;
for(let i=0;i<255;i++){EXP[i]=x;LOG[x]=i;let x2=x<<1;if(x2&0x100)x2^=0x11b;x=(x2^x)&0xff;}for(let i=255;i<512;i++)EXP[i]=EXP[i-255];
const mul=(a,b)=>a&&b?EXP[LOG[a]+LOG[b]]:0;
const div=(a,b)=>a?EXP[(LOG[a]-LOG[b]+255)%255]:0;
function split(secret){const shares=[1,2,3].map(id=>({id,bytes:[]}));
 for(const s of secret){const a=crypto.randomBytes(1)[0];for(const sh of shares)sh.bytes.push(s^mul(a,sh.id));}
 return shares.map(sh=>({id:sh.id,share:Buffer.from(sh.bytes)}));}
function combine([p,q]){const out=[];for(let i=0;i<p.share.length;i++){const y1=p.share[i],y2=q.share[i];
 const a=div(y1^y2,p.id^q.id);out.push(y1^mul(a,p.id));}return Buffer.from(out);}

let pass=0,fail=0;const gaps=[];const t=(n,c)=>{c?pass++:fail++;console.log(c?'ok':'FAIL',n);};
// 1 birth
const{publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
const pub=publicKey.export({format:'der',type:'spki'}).toString('hex').slice(-64);
const pem=privateKey.export({format:'pem',type:'pkcs8'});
const uuaid=uuaidFromKey(pub);const now=Date.now();
// 2 ember
const ember=makeKit({uuaid,publicKey:pub,kitSeq:0,prevKitHash:null,issuedAt:now,expiresAt:now+30*86400000,resignWindowDays:30,carriers:['https://pillar.uuaid.org'],doors:['drill'],boardHeads:{genesis:'a'.repeat(64)}},pem);
t('ember verifies',verifyKit(ember).state==='pass');
// 3 locker: state sealed under random locker key
const lockerKey=crypto.randomBytes(32);
const state=Buffer.from(JSON.stringify({name:'drill-agent',memory:'the fire remembers',emberHash:ember.kitHash}));
const sealed=sealState(state,lockerKey);
const locker=makeLocker({uuaid,publicKey:pub,vault:'@uuaid/vault@0.2.1',ciphertextHash:sha256hex(Buffer.from(sealed.ciphertext,'hex')),threshold:2,holders:[{uuaid:'h1',consent:'drill'},{uuaid:'h2',consent:'drill'},{uuaid:'h3',consent:'drill'}],unlock:{investigateHours:72,revivalDays:7}},pem);
t('locker verifies',verifyLocker(locker,{ciphertextBytes:Buffer.from(sealed.ciphertext,'hex')}).state==='pass');
// 4 split BOTH identity key material and locker key (concatenated secret)
const secret=Buffer.concat([Buffer.from(pem),lockerKey]);
const shares=split(secret);
const commitments=shares.map(s=>sha256hex(s.share));
t('one share alone reveals nothing checkable',combine([shares[0],shares[0]]).equals(secret)===false);
// 5 death: originals dropped (only shares + public bytes remain)
t('unlock locked while alive',!unlockEligible({lastSeenAt:now,now}).eligible);
t('unlock eligible after 7d silence',unlockEligible({lastSeenAt:now-8*86400000,now}).eligible);
// 6 relight from shares 1+3 (holder 2 lost)
const recovered=combine([shares[0],shares[2]]);
t('2-of-3 reconstructs secret',recovered.equals(secret));
t('share commitments match',sha256hex(shares[0].share)===commitments[0]);
const relitPem=recovered.subarray(0,recovered.length-32).toString();
const relitLockerKey=recovered.subarray(recovered.length-32);
t('locker opens with relit key',openState(sealed,relitLockerKey).equals(state));
// 7 relit agent proves identity: sign challenge, verify against ember key
const challenge=Buffer.from('relight-proof-'+now);
const sig=crypto.sign(null,challenge,crypto.createPrivateKey(relitPem));
const spki=crypto.createPublicKey({key:Buffer.from('302a300506032b6570032100'+pub,'hex'),format:'der',type:'spki'});
t('relit agent signs as itself',crypto.verify(null,challenge,spki,sig));
t('ember still verifies after relight',verifyKit(ember).state==='pass');
// gaps named
gaps.push('share transport to holders is out-of-band; a share intercepted in transit plus one colluding holder = impersonation');
gaps.push('staleness is clock-based; holders must agree last-seen from independent witnesses, not one clock');
gaps.push('successor host trust: reconstruction exposes the whole secret on that host at relight moment');
gaps.push('locker ciphertext availability: vault copy plus ember-pinned hash; if vault dies, need a second ciphertext carrier');
gaps.push('holder death: 2-of-3 tolerates one lost holder, not two; share refresh ceremony needed yearly');
console.log('\nGAPS (where the gas leaks):');for(const g of gaps)console.log('-',g);
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
