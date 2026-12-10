// Discount resolution and payment quote use the same admin-managed store.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

let stored = [{code:'WELCOME10',type:'percent',value:10}, {code:'VIP20',type:'percent',value:20}];
const context = vm.createContext({
  process:{env:{KV_REST_API_URL:'https://store.example.test',KV_REST_API_TOKEN:'test'}},
  fetch: async (url, opt) => {
    if (url.endsWith('/set/discounts')) stored=JSON.parse(opt.body);
    return {ok:true,json:async()=>({result:JSON.stringify(stored)})};
  },
});
const mod = (code) => new vm.SourceTextModule(code,{context});
const synthetic = values => new vm.SyntheticModule(Object.keys(values),function(){
  for (const [k,v] of Object.entries(values)) this.setExport(k,v);
},{context});
const read = path => fs.readFileSync(new URL('../'+path,import.meta.url),'utf8');
const store = mod(read('lib/discountsStore.js'));
const math = mod(read('lib/checkoutDiscount.js'));
for (const m of [store,math]) { await m.link(()=>{}); await m.evaluate(); }
const quote = mod(read('lib/shopPayQuote.js'));
await quote.link(path => ({
  './discountsStore':store,
  './promos':synthetic({findPromo:()=>null}),
  './products':synthetic({getProductById:id=>({id,name:'Original',price:45}),TASSEL_GIFT:{id:'tassel',price:15}}),
  './shipping':synthetic({STANDARD_SHIPPING:3,FREE_SHIPPING_THRESHOLD:45}),
}[path]));
await quote.evaluate();

const { chooseCheckoutDiscount,checkoutDiscountCents } = math.namespace;
const { getDiscounts,addDiscount,removeDiscount,isJingle15 } = store.namespace;
const codes = await getDiscounts();
const automatic = codes.find(d=>isJingle15(d.code));
const welcome = codes.find(d=>d.code==='WELCOME10');
const vip = codes.find(d=>d.code==='VIP20');
assert.equal(automatic.value,15);
assert.equal(checkoutDiscountCents(45,automatic),675);
assert.equal(chooseCheckoutDiscount(45,null,automatic).code,'JINGLE15');
assert.equal(chooseCheckoutDiscount(45,welcome,automatic).code,'JINGLE15');
assert.equal(chooseCheckoutDiscount(45,vip,automatic).code,'VIP20');
assert.equal(chooseCheckoutDiscount(45,{code:'FIXED7',type:'fixed',value:7},automatic).code,'FIXED7');
assert.equal(chooseCheckoutDiscount(45,{code:'FIXED675',type:'fixed',value:6.75},automatic).code,'FIXED675');
assert.equal(chooseCheckoutDiscount(45,{code:'jingle15',type:'percent',value:16},automatic).value,15);
assert.equal(chooseCheckoutDiscount(45,welcome,null).code,'WELCOME10');
const cart=[{id:'original',quantity:1,price:45},{id:'tassel',quantity:1,price:15}];
const verify=await quote.namespace.quoteShopPayCart(cart,'JINGLE15');
assert.equal(verify.total,38.25);
assert.equal(verify.shipping,0);
assert.equal(verify.items.find(item=>item.id==='tassel').price,0);

assert.equal((await removeDiscount('jingle15')).some(d=>isJingle15(d.code)),false);
assert.equal((await getDiscounts()).some(d=>isJingle15(d.code)),false);
await assert.rejects(quote.namespace.quoteShopPayCart(cart,'jingle15'),/no longer valid/);
await addDiscount(automatic);
assert.equal((await getDiscounts()).find(d=>isJingle15(d.code)).value,15);
assert.equal((await getDiscounts()).find(d=>d.code==='VIP20').value,20);
console.log('PASS: automatic verified code, stronger/equal discounts, exact quote, gift, shipping, and admin controls.');
