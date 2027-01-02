// Synthetic contacts, in-memory KV, no live email or tracking.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
const kv=new Map();
const ctx=vm.createContext({console,Date,process:{env:{KV_REST_API_URL:'https://kv.invalid',KV_REST_API_TOKEN:'synthetic'}},fetch:async(url,opt={})=>{
 const u=new URL(url);assert.equal(u.origin,'https://kv.invalid');const [,cmd,key]=u.pathname.split('/');
 if(cmd==='get')return{ok:true,json:async()=>({result:kv.get(key)||null})};
 if(cmd==='set'){kv.set(key,opt.body);return{ok:true,json:async()=>({result:'OK'})};}throw Error('Unexpected synthetic request');
}});
const cache=new Map();
const get=async(file)=>{if(file==='crypto'){if(!cache.has(file))cache.set(file,new vm.SyntheticModule(['randomUUID'],function(){this.setExport('randomUUID',randomUUID);},{context:ctx}));return cache.get(file);}
 if(!cache.has(file))cache.set(file,readFile(file,'utf8').then(source=>new vm.SourceTextModule(source,{context:ctx,identifier:file})));return cache.get(file);};
const load=async(file)=>{const m=await get(file);if(m.status==='unlinked')await m.link((spec,parent)=>get(spec==='crypto'?spec:path.join(path.dirname(parent.identifier),spec+'.js')));if(m.status==='linked')await m.evaluate();return m.namespace;};
const lead=(await load('pages/api/checkout-lead.js')).default,recovery=(await load('pages/api/email/checkout-capture.js')).default,leadsSync=await load('lib/email/leadsSync.js'),store=await load('lib/email/subscribersStore.js');
const fixture=()=>({setHeader(){},status(code){this.code=code;return this;},json(body){this.body=body;return this;},end(){return this;}});
const post=async(handler,body)=>{const r=fixture();await handler({method:'POST',body},r);return r;};
assert.equal((await post(lead,{email:'invalid@'})).code,400);
assert.equal((await post(lead,{email:' BUYER@example.test ',cart:[{id:'original',quantity:1}],source:'checkout'})).code,204);
assert.equal(JSON.parse(kv.get('checkout_leads'))[0].email,'buyer@example.test');
assert.equal((await post(recovery,{email:'buyer@example.test',consent:false})).body.skipped,'no consent');
assert.equal(await store.findSubscriber('buyer@example.test'),null);
assert.equal((await leadsSync.syncStoreLeads()).subscribersSynced,0);
assert.equal(await store.findSubscriber('buyer@example.test'),null);
const body={email:'buyer@example.test',consent:true,cartValue:45,items:[{id:'original',quantity:1,price:45}]};
assert.equal((await post(recovery,body)).code,200);
let sub=await store.findSubscriber(body.email);assert.equal(sub.status,'subscribed');assert.ok(sub.checkoutStartedAt);
await store.touchLastOrder(body.email,Date.now());assert.equal((await store.findSubscriber(body.email)).checkoutStartedAt,null);
assert.equal((await post(recovery,body)).code,200);
assert.equal((await post(recovery,{email:body.email,consent:false,withdrawCheckout:true})).code,200);
assert.equal((await store.findSubscriber(body.email)).status,'unsubscribed');
assert.equal((await post(recovery,body)).body.skipped,'not subscribed');
assert.equal((await store.findSubscriber(body.email)).checkoutStartedAt,null);
await store.addSubscriberManually('bounced@example.test','manual');await store.suppressByEmail('bounced@example.test','bounce');
await post(recovery,{...body,email:'bounced@example.test'});assert.equal((await store.findSubscriber('bounced@example.test')).status,'suppressed');
const hooks=await readFile('lib/email/orderHooks.js','utf8');assert.doesNotMatch(hooks,/addSubscriberManually/);assert.match(hooks,/sendTransactionalEmail/);
console.log('PASS valid contact storage, opt-in recovery, no blind import, purchase exit, withdrawal and unsubscribe/suppression.');
