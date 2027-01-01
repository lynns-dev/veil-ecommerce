// Synthetic-only: no real data, outbound HTTP, Meta SDK or payment processor.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import crypto from 'node:crypto';
import path from 'node:path';
async function modules(ctx) {
 const cache=new Map();
 const get=async(file)=>{
   if(file==='crypto') {
     if(!cache.has(file))cache.set(file,new vm.SyntheticModule(['default'],function(){this.setExport('default',crypto);},{context:ctx}));
     return cache.get(file);
   }
   if(!cache.has(file))cache.set(file,new vm.SourceTextModule(await readFile(file,'utf8'),{context:ctx,identifier:file}));
   return cache.get(file);
 };
 const load=async(file)=>{const m=await get(file);if(m.status==='unlinked')await m.link((spec,parent)=>get(spec==='crypto'?spec:path.join(path.dirname(parent.identifier),spec+'.js')));if(m.status==='linked')await m.evaluate();return m.namespace;};
 return load;
}
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
async function browserFixture(allowed,p='/') {
 const window={navigator:{},location:{origin:'https://veilpuff.com',pathname:p},localStorage:storage(),sessionStorage:storage(),addEventListener(){}};
 const scripts=[];
 const document={cookie:allowed?'veil-meta-ad-pref=allow':'',querySelector:()=>scripts[0],createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}};
 const ctx=vm.createContext({window,document,console,URL,process:{env:{NEXT_PUBLIC_META_PIXEL_ID:'1947838263296973'}},fetch(){throw Error('Unmocked fetch');}});
 const load=await modules(ctx);
 return {window,document,scripts,fb:await load('lib/fbPixel.js'),identity:await load('lib/identity.js'),purchase:await load('lib/browserPurchase.js'),session:await load('lib/session.js'),consent:await load('lib/metaConsent.js')};
}
let b=await browserFixture(false);
assert.equal(b.fb.fbTrack('PageView'),false);assert.equal(b.scripts.length,0);
assert.equal(b.consent.showFirstVisitPreference('/'),true);
for (const route of ['/checkout','/checkout-square','/stripe-return','/afterpay/return','/amazon-pay','/admin/orders','/success','/offer3','/privacy']) assert.equal(b.consent.showFirstVisitPreference(route),false);
assert.equal(b.fb.metaPreferenceRequiresReload(),false);
b.window.navigator.globalPrivacyControl=true;assert.equal(b.consent.showFirstVisitPreference('/'),false);delete b.window.navigator.globalPrivacyControl;
b.window.localStorage.setItem('veil-identity',JSON.stringify({email:'old@example.test'}));
assert.equal(b.identity.getIdentity().email,'');assert.equal(b.window.localStorage.getItem('veil-identity'),null);
b.document.cookie='veil-meta-ad-pref=allow';
assert.equal(b.consent.showFirstVisitPreference('/'),false);
assert.equal(b.fb.metaPreferenceRequiresReload(),false);
assert.equal(b.fb.fbTrack('PageView'),true);
assert.equal(Object.keys(b.window.fbq.queue[0][2]).length,0);
b.identity.rememberIdentity({email:' NEW@example.test '});
assert.equal(b.fb.fbTrack('AddToCart',{},'evt'),true);
const init=b.window.fbq.queue.filter(x=>x[0]==='init');
assert.equal(init.length,2);assert.equal(init[1][2].em,'new@example.test');
assert.equal(init[1][2].external_id,b.session.getSessionId());
assert.equal(b.window.localStorage.getItem('veil-identity'),null);
b.identity.rememberIdentity({email:'different@example.test'});
assert.equal(b.fb.fbTrack('Purchase',{},'evt2'),false);
assert.ok(b.window.fbq.queue.some(x=>x[0]==='consent'&&x[1]==='revoke'));
b=await browserFixture(true,'/stripe-return');assert.equal(b.fb.fbTrack('PageView'),false);assert.equal(b.scripts.length,0);
const digest=crypto.createHash('sha256').update('synthetic@example.test').digest('hex');
b.identity.acceptReturnMatch({emailHash:digest,sessionId:b.session.getSessionId()});b.window.location.pathname='/success';
assert.equal(b.purchase.trackVerifiedPurchase({orderId:'pi_synthetic',amount:45}),true);
assert.ok(b.window.fbq.queue.some(x=>x[0]==='init'&&x[2].em===digest));
assert.ok(b.window.fbq.queue.some(x=>x[0]==='track'&&x[1]==='Purchase'&&x[3].eventID==='order_pi_synthetic'));
assert.equal(b.purchase.trackVerifiedPurchase({orderId:'pi_synthetic',amount:45}),true);
assert.equal(b.window.fbq.queue.filter(x=>x[1]==='Purchase').length,1);
b.window.navigator.globalPrivacyControl=true;assert.equal(b.fb.fbTrack('ViewContent'),false);
const kv=new Map(), vendor=[], diag=[];let failRevoke=false;
const grant='a'.repeat(64),env={KV_REST_API_URL:'https://kv.invalid',KV_REST_API_TOKEN:'synthetic',NEXT_PUBLIC_META_PIXEL_ID:'1947838263296973',META_CAPI_ACCESS_TOKEN:'wrong-generic-synthetic'};
const ctx=vm.createContext({console,URL,AbortSignal,process:{env},fetch:async(url,o)=>{
 if(url==='https://kv.invalid') {const [cmd,key,value]=JSON.parse(o.body);if(cmd==='GET')return {ok:true,json:async()=>({result:kv.get(key)||null})};if(cmd==='SET'){kv.set(key,value);return {ok:true,json:async()=>({result:'OK'})};}if(cmd==='DEL'){if(failRevoke)return {ok:false,json:async()=>({error:'synthetic failure'})};kv.delete(key);return {ok:true,json:async()=>({result:1})};}}
 if(url.startsWith('https://kv.invalid/set/')) {diag.push(JSON.parse(o.body));return {ok:true};}
 if(url.startsWith('https://graph.facebook.com/')){vendor.push({url,body:JSON.parse(o.body)});return {ok:true,status:200,json:async()=>({events_received:1})};}
 throw Error('Blocked all other network');
}});
const load=await modules(ctx);const capi=await load('lib/metaCapi.js'),consent=await load('lib/metaConsentServer.js'),match=await load('lib/metaReturnIdentity.js');
const req={cookies:{'veil-meta-ad-pref':'allow','veil-meta-ad-grant':grant,_fbp:'synthetic'},headers:{'user-agent':'test-agent','x-veil-checkout-session':'test-session'}};
assert.equal(capi.getBrowserContext({headers:{}}).consentGrant,undefined);
assert.equal(capi.getBrowserContext({...req,headers:{...req.headers,'sec-gpc':'1'}}).consentGrant,undefined);
const userData=capi.buildUserData(capi.getBrowserContext(req),{email:'Synthetic@example.test',externalId:'test-session'});
assert.equal(userData.em,digest);assert.equal(userData.external_id,'test-session');
const payload={eventName:'Purchase',eventId:'order_pi_synthetic',eventSourceUrl:'https://veilpuff.com/checkout?session_id=private#frag',userData,customData:{value:45},consentGrant:grant};
assert.equal((await capi.sendCapiEvent(payload)).consentBlocked,true);assert.equal(vendor.length,0);
kv.set('veil:meta-consent:'+grant,'allow');
assert.match((await capi.sendCapiEvent(payload)).error,/New dataset access token/);assert.equal(vendor.length,0);
env.META_CAPI_ACCESS_TOKEN_1947838263296973='dataset-synthetic';
assert.equal((await capi.sendCapiEvent(payload)).ok,true);
assert.equal(vendor[0].body.data[0].event_source_url,'https://veilpuff.com/checkout');
assert.equal(vendor[0].body.data[0].user_data.em,digest);
assert.equal(vendor[0].body.data[0].user_data.external_id,'test-session');
assert.ok(diag[0].presence.email&&diag[0].presence.externalId);assert.ok(!JSON.stringify(diag).includes(digest));
const pending={sessionId:'test-session',browser:{consentGrant:grant}};
assert.equal((await match.verifiedReturnMatch(req,pending,'synthetic@example.test')).emailHash,digest);
assert.equal(await match.verifiedReturnMatch({...req,headers:{...req.headers,'x-veil-checkout-session':'other'}},pending,'synthetic@example.test'),null);
const privacy=(await load('pages/api/meta/privacy.js')).default;
const reqPrivacy={...req,method:'POST',body:{allow:false},headers:{origin:'https://veilpuff.com',host:'veilpuff.com'}};
const responseFixture=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},status(code){this.code=code;return this;},json(data){this.data=data;return this;},end(){return this;}});
failRevoke=true;
let res=responseFixture();await privacy(reqPrivacy,res);
assert.equal(res.code,503);
assert.match(res.headers['Set-Cookie'],/veil-meta-ad-pref=deny/);
assert.ok(!res.headers['Set-Cookie'].includes('veil-meta-ad-grant'));
assert.equal(await consent.activeGrant(grant),true); // failed KV deletion; keep cookie for retry
failRevoke=false;
res=responseFixture();await privacy(reqPrivacy,res);
assert.equal(res.code,200);
assert.ok(res.headers['Set-Cookie'].some(c=>c.includes('veil-meta-ad-grant=;')&&c.includes('HttpOnly')&&c.includes('Max-Age=0')));

assert.equal((await capi.sendCapiEvent(payload)).consentBlocked,true);assert.equal(vendor.length,1);
assert.equal(await match.verifiedReturnMatch(req,pending,'synthetic@example.test'),null);
console.log('PASS synthetic consent deny/grant/revoke, identity upgrade and stale guard, same-session paid-return matching, dedupe fallback, CAPI token isolation, URL stripping, presence-only diagnostic, GPC, first-choice routes, fresh consent, failed-revoke cookie retention and retry block.');
