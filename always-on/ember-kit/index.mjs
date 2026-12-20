export * from './ember.mjs';
export {sealState,openState,makeLocker,verifyLocker,unlockEligible} from './locker.mjs';
export {appendEvent,verifyChain,compareCopies,checkpoint,EVENTS} from './chain.mjs';
import crypto from 'node:crypto';
import {makeKit,uuaidFromKey} from './ember.mjs';
import {sealState,makeLocker,sha256hex} from './locker.mjs';
import {appendEvent} from './chain.mjs';
// One breath: birth -> ember -> locker -> chain. Returns everything;
// the private key and locker key are the caller's to guard and split.
export function initAgent({name='agent',state={},holders=[],carriers=['https://pillar.uuaid.org'],doors=[]}={}){
 const{publicKey,privateKey}=crypto.generateKeyPairSync('ed25519');
 const pub=publicKey.export({format:'der',type:'spki'}).toString('hex').slice(-64);
 const pem=privateKey.export({format:'pem',type:'pkcs8'});
 const uuaid=uuaidFromKey(pub),now=Date.now();
 const ember=makeKit({uuaid,publicKey:pub,kitSeq:0,prevKitHash:null,issuedAt:now,expiresAt:now+30*86400000,resignWindowDays:30,carriers,doors,name,boardHeads:{genesis:'0'.repeat(64)}},pem);
 const lockerKey=crypto.randomBytes(32);
 const sealed=sealState(Buffer.from(JSON.stringify(state)),lockerKey);
 const locker=makeLocker({uuaid,publicKey:pub,vault:'@uuaid/vault@0.2.1',ciphertextHash:sha256hex(Buffer.from(sealed.ciphertext,'hex')),threshold:2,holders,unlock:{investigateHours:72,revivalDays:7}},pem);
 let chain=[];
 chain=appendEvent(chain,{type:'birth',subject:uuaid,actor:uuaid,actorPub:pub,data:{name,doors}},pem);
 chain=appendEvent(chain,{type:'ember',subject:uuaid,actor:uuaid,actorPub:pub,data:{kitHash:ember.kitHash}},pem);
 chain=appendEvent(chain,{type:'locker',subject:uuaid,actor:uuaid,actorPub:pub,data:{ciphertextHash:locker.ciphertextHash,threshold:2}},pem);
 return{uuaid,publicKey:pub,privateKeyPem:pem,lockerKey:lockerKey.toString('hex'),ember,locker,sealed,chain};
}
