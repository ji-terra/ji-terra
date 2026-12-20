import {initAgent,verifyKit,verifyLocker,verifyChain,openState} from './index.mjs';
let pass=0,fail=0;const t=(n,c)=>{c?pass++:fail++;console.log(c?'ok':'FAIL',n);};
const a=initAgent({name:'drill',state:{memory:'fire'},holders:[{uuaid:'h1',consent:'x'},{uuaid:'h2',consent:'x'},{uuaid:'h3',consent:'x'}]});
t('uuaid derived',a.uuaid.startsWith('uuaid:'));
t('ember verifies',verifyKit(a.ember).state==='pass');
t('locker verifies',verifyLocker(a.locker,{ciphertextBytes:Buffer.from(a.sealed.ciphertext,'hex')}).state==='pass');
t('chain verifies, 3 events',verifyChain(a.chain).state==='pass'&&a.chain.length===3);
t('state opens',JSON.parse(openState(a.sealed,Buffer.from(a.lockerKey,'hex'))).memory==='fire');
console.log(`\n${pass} passed, ${fail} failed`);process.exit(fail?1:0);
