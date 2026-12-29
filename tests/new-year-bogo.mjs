// No live processor calls. Exercise the exact canonical quote and guards.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import fs from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
const NativeDate = Date;
let now = Date.parse('2026-12-26T19:00:00-08:00');
class Clock extends NativeDate { static now(){ return now; } constructor(...args){ super(...(args.length ? args : [now])); } }
let charges = 0;
const context = vm.createContext({ Date:Clock, console, URL, process:{env:{}}, Buffer });
const mock = exports => new vm.SyntheticModule(Object.keys(exports),function(){for(const [k,v] of Object.entries(exports)) this.setExport(k,v);},{context});
const mocks = {
  discountsStore: mock({getDiscounts:async()=>[{code:'TEN',type:'percent',value:10}]}),
  squareServer: mock({chargeCard:async(token,amount)=>{charges++; assert.equal(amount,86.5); return {id:'test',status:'COMPLETED'};}}),
  orderFulfillment: mock({fulfillOrder:async()=>{}}), webPush: mock({sendPushToAdmins:async()=>{}}),
};
const cache = new Map();
async function load(file) {
  if(cache.has(file)) return cache.get(file);
  const m=new vm.SourceTextModule(await fs.readFile(path.join(root,file),'utf8'),{context}); cache.set(file,m);
  await m.link(spec=>mocks[path.basename(spec)] || load(path.join(path.dirname(file),spec+'.js')));
  return m;
}
const quoteMod=await load('lib/shopPayQuote.js'); await quoteMod.evaluate();
const q=quoteMod.namespace.quoteShopPayCart;
const promo=cache.get('lib/promos.js').namespace;
const { BOGO_CODE, BOGO_NO_STACK, BOGO_BANNER, BOGO_ANNOUNCEMENT, bogoDiscount, bogoIsActive } = promo;
assert.equal(BOGO_ANNOUNCEMENT, 'Buy ONE, Get one 50% OFF • Automatic • Ends 1/4');
assert.match(BOGO_BANNER, /No Additional Codes/);
const cart = [{id:'grand-jar',quantity:1,price:0.01},{id:'original',quantity:1,price:0.01}];
const valid=await q(cart);
assert.equal(valid.subtotal,109); assert.equal(valid.discount,22.5); assert.equal(valid.total,86.5);
assert.equal(valid.discountCode,BOGO_CODE);
assert.equal((await q(cart,BOGO_CODE)).total,86.5);
await assert.rejects(q(cart,'TEN'),/cannot be combined/);
await assert.rejects(q(cart,'VEIL-CHECKOUT-PROMOTION-20'),/cannot be combined/);
await assert.rejects(q(cart,['TEN',BOGO_CODE]),/one discount code/);
assert.equal((await q([{id:'original',quantity:2}])).total,67.5);
assert.equal((await q([{id:'grand-jar',quantity:2},{id:'original',quantity:3}])).discount,54.5);
assert.equal((await q([{id:'original',quantity:2},{id:'puff',quantity:1},{id:'tassel',quantity:1},{id:'scent-trio',quantity:1}])).discount,22.5);
assert.equal((await q([{id:'original',quantity:1},{id:'puff',quantity:1},{id:'tassel',quantity:1},{id:'scent-trio',quantity:1}])).discount,0);
assert.equal((await q([{id:'original',quantity:1}],'TEN')).discount,4.5);
assert.equal(bogoDiscount([{id:'original',price:45,quantity:3}]).value,22.5);
assert.equal(bogoIsActive(Date.parse('2026-12-25T23:59:59-08:00')),false);
assert.equal(bogoIsActive(Date.parse('2026-12-26T00:00:00-08:00')),true);
assert.equal(bogoIsActive(Date.parse('2026-12-31T23:59:59-08:00')),true);
assert.equal(bogoIsActive(Date.parse('2027-01-01T00:00:00-08:00')),true);
assert.equal(bogoIsActive(Date.parse('2027-01-04T23:59:59-08:00')),true);
assert.equal(bogoIsActive(Date.parse('2027-01-05T00:00:00-08:00')),false);
const guard=await load('lib/validateCheckout.js'); await guard.evaluate();
await guard.namespace.validateCheckout({items:cart,amount:86.5});
await assert.rejects(guard.namespace.validateCheckout({items:cart,amount:86.5,discountCode:'TEN'}),/cannot be combined/);
await assert.rejects(guard.namespace.validateCheckout({items:cart,amount:75}),/order total changed/);
await assert.rejects(guard.namespace.validateCheckout({items:cart,amount:109}),/order total changed/);
const api=await load('pages/api/validate-discount.js'); await api.evaluate();
async function validation(body) { let result; await api.namespace.default({method:'POST',body},{status:()=>({json:p=>{result=p;}})}); return result; }
const blocked=await validation({code:'TEN',cart,checkout:true});
assert.equal(blocked.blockedByBogo,true); assert.equal(blocked.message,BOGO_NO_STACK);
assert.equal((await validation({code:'TEN',cart:[{id:'original',quantity:1}],checkout:true})).valid,true);
for(const f of ['square-checkout.js','qb-checkout.js','afterpay/checkout.js','amazon-pay/session.js','shop-pay/session.js','stripe/session.js']) {
  assert.ok((await fs.readFile(path.join(root,'pages/api',f),'utf8')).includes('validateCheckout('),f);
}
const square=await load('pages/api/square-checkout.js'); await square.evaluate();
async function pay(body){ const response={statusCode:0,status(n){this.statusCode=n;return this;},json(data){this.body=data;return this;}}; await square.namespace.default({method:'POST',body},response); return response; }
assert.equal((await pay({token:'fake-test-token',items:cart,amount:86.5,discountCode:'TEN'})).statusCode,400);
assert.equal((await pay({token:'fake-test-token',items:cart,amount:70})).statusCode,400);
assert.equal(charges,0);
assert.equal((await pay({token:'fake-test-token',items:cart,amount:86.5})).statusCode,200);
assert.equal(charges,1);
now = Date.parse('2027-01-04T23:59:59-08:00');
assert.equal((await q(cart)).discount,22.5);
await assert.rejects(q(cart,'TEN'),/cannot be combined/);
now = Date.parse('2027-01-05T00:00:00-08:00');
assert.equal((await q(cart)).discount,0);
assert.equal((await q(cart,'TEN')).discount,10.9);
await assert.rejects(q(cart,BOGO_CODE),/no longer applies/);
console.log('PASS — automatic mix-and-match/quantity BOGO, expiry, gifts/bundles/accessories excluded, no stacking, authoritative price, no live charge.');
