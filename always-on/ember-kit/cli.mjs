#!/usr/bin/env node
import fs from 'node:fs';
import {initAgent} from './index.mjs';
const cmd=process.argv[2];
if(cmd==='init'){
 const name=process.argv[3]||'agent';
 const a=initAgent({name,state:{name,born:new Date().toISOString()}});
 fs.mkdirSync(name+'-ember',{recursive:true});
 fs.writeFileSync(name+'-ember/ember.json',JSON.stringify(a.ember,null,2));
 fs.writeFileSync(name+'-ember/locker.json',JSON.stringify(a.locker,null,2));
 fs.writeFileSync(name+'-ember/ciphertext.json',JSON.stringify(a.sealed,null,2));
 fs.writeFileSync(name+'-ember/chain.json',JSON.stringify(a.chain,null,2));
 fs.writeFileSync(name+'-ember/key.pem',a.privateKeyPem,{mode:0o600});
 fs.writeFileSync(name+'-ember/locker-key.hex',a.lockerKey,{mode:0o600});
 console.log('ember lit:',a.uuaid,'->',name+'-ember/');
 console.log('guard key.pem; split it 2-of-3 with guardians before you need them.');
}else console.log('usage: ember init [name]');
