// Veil checkout component test with synthetic contacts and Stripe mocks.
// No customer event or payment is sent to external services.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const babel = require('next/dist/compiled/babel/core');
const compile = path => babel.transformFileSync(path, {
  babelrc:false,configFile:false,
  presets:[[require.resolve('next/babel'),{'preset-env':{modules:false,targets:{node:'current'}},'preset-react':{runtime:'classic'}}]],
}).code;

const address = { name:'Test Buyer', address:'1 Example Way', apt:'', city:'Los Angeles', state:'CA', zip:'90012', phone:'' };
const email='buyer@example.test';
const pr={...address,city:'San Juan',state:'PR',zip:'00901'};

async function fixture(saved, price = 45, discount = { code:'WELCOME10', type:'percent', value:10 }) {
  let slots=[], cursor=0, submits=0;
  const React = {
    Fragment: Symbol('Fragment'),
    createElement:(type,props,...children)=>({type,props:{...props,children}}),
    useState: initial => {const i=cursor++; if(!(i in slots)) slots[i]=typeof initial==='function'?initial():initial;
      return [slots[i], value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];},
    useRef: value => slots[cursor++] ??= {current:value},
    useMemo: fn => slots[cursor++] ??= fn(),
    useCallback:fn=>fn,
    useEffect:()=>{},
  };
  const cart=[{id:'original',quantity:1,price},{id:'tassel',quantity:1,price:0}];
  const saving = Math.round(price * discount.value) / 100;
  const context=vm.createContext({console,process:{env:{NEXT_PUBLIC_STRIPE_CHECKOUT_ENABLED:'true'}},
    window:{location:{href:'https://example.test/checkout'}},fetch:()=>{throw Error('Unmocked network call');}});
  const mock = values => new vm.SyntheticModule(Object.keys(values),function(){for(const [k,v] of Object.entries(values))this.setExport(k,v);},{context});
  const methods = {
    react:{default:React},router:{useRouter:()=>({})},
    theme:{T:{ink:'#111',soft:'#777',line:'#ccc'},S:{}},
    useCart:{useCart:()=>({cart,total:price,discountedTotal:price-saving,codeDiscountAmount:saving,appliedDiscount:discount,hydrated:true})},
    products:{TASSEL_GIFT:{id:'tassel',price:15}},
    checkoutProgress:{loadCheckoutProgress:()=>saved,saveCheckoutProgress:()=>{},clearCheckoutProgress:()=>{}},
    fbPixel:{generateEventId:()=> 'fixture',fbTrack:()=>{},refreshPixelIdentity:()=>{}},
    session:{getSessionId:()=> 'fixture'},identity:{getIdentity:()=>({}),rememberIdentity:()=>{}},
    attribution:{getStoredAttribution:()=>({})},checkoutStage:{setCheckoutStep:()=>{}},funnelTracking:{firstTimeThisSession:()=>false,cartSignature:()=>''},
    experiments:{trackExpStep:()=>{}},paymentFetch:{paymentFetch:()=>{throw Error('No payments');}},
    emailPlatform:{captureCheckoutEmail:()=>{}},amazonPayClient:{renderAmazonPayButton:async()=>false},
    squareClient:Object.fromEntries(['createSquareCard','tokenizeSquareCard','createApplePayButton','createGooglePayButton','tokenizeWallet'].map(n=>[n,()=>{throw Error('Unexpected Square usage');}])),
  };
  const local=new Set(['shipping','cartTotals','checkoutDelivery','stripeExpressCheckout']);
  const map=new Map();
  function link(spec) {
    const name=spec.split('/').at(-1);
    if (local.has(name)) {
      if (!map.has(name)) map.set(name,new vm.SourceTextModule(fs.readFileSync('lib/'+name+'.js','utf8'),{context}));
      return map.get(name);
    }
    if (spec.startsWith('@babel/runtime/')) return mock({default:require('next/dist/compiled/'+spec)});
    return mock(methods[name]||{default:name});
  }
  const mod=new vm.SourceTextModule(compile('pages/checkout.jsx'),{context});
  await mod.link(link);await mod.evaluate();
  const render=()=>{cursor=0;return mod.namespace.default();};
  function walk(node, visible=true) {
    if (Array.isArray(node)) return node.flatMap(n=>walk(n,visible));
    if (!node || typeof node!=='object' || (visible && node.props?.['aria-hidden']===true)) return [];
    return [node,...walk(node.props?.children,visible)];
  }
  const find = (match, visible=true) => walk(render(),visible).find(match);
  const button = name => find(n=>n.type==='button'&&n.props.children.includes(name));
  const form = name => find(n=>n.type==='form'&&n.props['aria-label']===name);
  const wallet=()=>find(n=>n.type==='ExpressStripeCheckout');
  const orderSummary=()=>render().props.summary;
  const payment=(visible=true)=>find(n=>n.type==='DeferredStripePayment',visible);
  const addressField=prefix=>find(n=>n.type==='AddressFields'&&n.props.idPrefix===prefix);
  const emailField=()=>find(n=>n.type==='input'&&n.props.type==='email');
  const ready=()=>{payment(false).props.onReady(true);payment(false).props.submitRef.current=async()=>{submits++;};};
  return {render, find, button, form, wallet, orderSummary, payment, addressField, emailField, ready, submits:()=>submits};
}
const event={preventDefault() {}};
const qa=await fixture();
assert.equal(qa.wallet().props.amount,43.50);
assert.equal(qa.wallet().props.freeShipping,false);
assert.equal(qa.orderSummary().props.shippingCost,3);
assert.equal(qa.orderSummary().props.hasGift,true);
const settled=qa.wallet().props.onSettled;
assert.equal(qa.payment(),undefined,'payment fields hidden during delivery');
assert.ok(qa.payment(false),'card session can prewarm');
assert.ok(qa.button('Continue to payment'));
assert.equal(qa.button('Pay now'),undefined);
assert.doesNotMatch(JSON.stringify(qa.render(),(k,v)=>k==='current'?undefined:v),/Enter your shipping address to see available shipping methods/);
await qa.form('Contact and delivery').props.onSubmit(event);
assert.equal(qa.find(n=>n.props?.role==='alert').props.role,'alert');
qa.emailField().props.onChange({target:{value:email}});
qa.addressField('ship').props.onChange({...address,zip:'00901'});
await qa.form('Contact and delivery').props.onSubmit(event);
assert.equal(qa.payment(),undefined,'mismatched Puerto Rico ZIP does not advance');
qa.addressField('ship').props.onChange(address);
assert.match(qa.orderSummary().props.shippingEstimate,/3–5 business days/);
await qa.form('Contact and delivery').props.onSubmit(event);
assert.equal(qa.wallet().props.onSettled,settled);
assert.equal(qa.emailField(),undefined);
assert.equal(qa.payment().props.getPayload().discountCode,'WELCOME10');
assert.equal(qa.payment().props.getPayload().amount,43.50);
assert.equal(qa.button('Pay now').props.disabled,true);
qa.ready();
assert.equal(qa.button('Pay now').props.disabled,false);
qa.find(n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:false}});
assert.equal(qa.button('Pay now').props.disabled,true);
qa.addressField('bill').props.onChange({...address,address:'2 Example Way'});
assert.equal(qa.button('Pay now').props.disabled,false);
await qa.form('Payment details').props.onSubmit(event);
assert.equal(qa.submits(),1);
qa.button('Back to delivery').props.onClick();
assert.equal(qa.emailField().props.value,email);
assert.equal(qa.addressField('ship').props.value.address,address.address);
assert.equal(qa.submits(),1,'navigating does not place an order');
const resumed=await fixture({step:2,email,shipping:pr});
assert.ok(resumed.form('Payment details'));
assert.match(resumed.orderSummary().props.shippingEstimate,/Puerto Rico: 10 days/);
const invalid=await fixture({step:2,email,shipping:{...pr,zip:'90012'}});
assert.ok(invalid.form('Contact and delivery'));
const below=await fixture(null,35);
assert.equal(below.orderSummary().props.shippingCost,3);
assert.equal(below.wallet().props.freeShipping,false);
assert.equal(below.wallet().props.amount,34.5);
const exact = await fixture({step:2,email,shipping:address},50,{code:'JINGLE15',type:'percent',value:15});
assert.equal(exact.orderSummary().props.shippingCost,3);
assert.equal(exact.payment().props.getPayload().amount,45.50);
const jingle = await fixture({step:2,email,shipping:address},50.01,{code:'JINGLE15',type:'percent',value:15});
assert.equal(jingle.wallet().props.discountCode,'JINGLE15');
assert.equal(jingle.wallet().props.amount,42.51);
assert.equal(jingle.payment().props.getPayload().discountCode,'JINGLE15');
assert.equal(jingle.payment().props.getPayload().amount,42.51);
assert.equal(jingle.orderSummary().props.shippingCost,0);
assert.equal(jingle.orderSummary().props.hasGift,true);
console.log('PASS: Veil two-step delivery and payment, retained opt-in, stable upfront express, discount, $3/free shipping and free tassel, guarded payment, separate billing and Puerto Rico.');
