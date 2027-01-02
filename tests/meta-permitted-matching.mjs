// Synthetic-only: no real data, outbound HTTP, Meta SDK or payment processor.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
import crypto from 'node:crypto';
import {isIP} from 'node:net';
import path from 'node:path';
async function modules(ctx) {
 const cache=new Map();
 const get=async(file)=>{
   if(file==='net'){if(!cache.has(file))cache.set(file,new vm.SyntheticModule(['isIP'],function(){this.setExport('isIP',isIP);},{context:ctx}));return cache.get(file);}
   if(file==='crypto') {
     if(!cache.has(file))cache.set(file,new vm.SyntheticModule(['default'],function(){this.setExport('default',crypto);},{context:ctx}));
     return cache.get(file);
   }
   if(!cache.has(file))cache.set(file,readFile(file,'utf8').then(source=>new vm.SourceTextModule(source,{context:ctx,identifier:file})));
   return cache.get(file);
 };
 const load=async(file)=>{const m=await get(file);if(m.status==='unlinked')await m.link((spec,parent)=>get(['crypto','net'].includes(spec)?spec:path.join(path.dirname(parent.identifier),spec+'.js')));if(m.status==='linked')await m.evaluate();return m.namespace;};
 return load;
}
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)||null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)};};
async function browserFixture(allowed,p='/') {
 const window={navigator:{},location:{origin:'https://veilpuff.com',hostname:'veilpuff.com',pathname:p,get href(){return this.origin+this.pathname+(this.search||'');}},localStorage:storage(),sessionStorage:storage(),addEventListener(){},dispatchEvent(){}};
 const scripts=[];
 const document={cookie:allowed?'veil-meta-ad-pref=allow':'',querySelector:()=>scripts[0],createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}};
 const ctx=vm.createContext({window,document,console,URL,Event,process:{env:{NEXT_PUBLIC_META_PIXEL_ID:'1947838263296973'}},fetch:async()=>({ok:true,json:async()=>({permission:'allow'})})});
 const load=await modules(ctx);
 return {window,document,scripts,fb:await load('lib/fbPixel.js'),identity:await load('lib/identity.js'),purchase:await load('lib/browserPurchase.js'),session:await load('lib/session.js'),consent:await load('lib/metaConsent.js'),safety:await load('lib/metaSafety.js')};
}
let b=await browserFixture(false);
assert.equal(b.fb.fbTrack('PageView'),false);assert.equal(b.scripts.length,0);
assert.equal(b.fb.metaPreferenceRequiresReload(),false);
b.window.navigator.globalPrivacyControl=true;assert.equal(b.consent.browserAdsAllowed(),false);delete b.window.navigator.globalPrivacyControl;
b.window.localStorage.setItem('veil-identity',JSON.stringify({email:'old@example.test'}));
assert.equal(b.identity.getIdentity().email,'');assert.equal(b.window.localStorage.getItem('veil-identity'),null);
b.document.cookie='veil-meta-ad-pref=allow';
assert.equal(b.consent.browserAdsAllowed(),false);await b.consent.ensureAdsPreference();assert.equal(b.consent.browserAdsAllowed(),true);
assert.equal(b.fb.metaPreferenceRequiresReload(),false);
assert.equal(b.safety.safeMetaBrowserUrl(b.window.location),true);
assert.equal(b.safety.safeMetaBrowserUrl({href:'https://veilpuff.com/?utm_source=facebook&utm_campaign=Winter+Sale&fbclid=abc123'}),true);
assert.equal(b.safety.safeMetaBrowserUrl({href:'https://veilpuff.com/?email=person%40example.test'}),false);
assert.equal(b.safety.safeMetaBrowserUrl({href:'https://veilpuff.com/?utm_campaign=person%40example.test'}),false);
assert.equal(b.safety.safeMetaBrowserUrl({href:'https://veilpuff.com/stripe-return?session_id=abc'}),false);
assert.equal(b.fb.fbTrack('PageView'),true);
assert.equal(Object.keys(b.window.fbq.queue.find(x=>x[0]==='init')[2]).length,0);
b.identity.rememberIdentity({email:' NEW@example.test '});
assert.equal(b.fb.fbTrack('AddToCart',{},'evt'),true);
const init=b.window.fbq.queue.filter(x=>x[0]==='init');
assert.equal(init.length,2);assert.equal(init[1][2].em,'new@example.test');
assert.equal(init[1][2].external_id,b.session.getSessionId());
assert.equal(b.window.localStorage.getItem('veil-identity'),null);
b.identity.rememberIdentity({email:'different@example.test'});
assert.equal(b.fb.fbTrack('Purchase',{content_ids:['original']},'evt2'),false);
assert.ok(b.window.fbq.queue.some(x=>x[0]==='consent'&&x[1]==='revoke'));
b=await browserFixture(true,'/stripe-return');await b.consent.ensureAdsPreference(true);assert.equal(b.fb.fbTrack('PageView'),false);assert.equal(b.scripts.length,0);
const digest=crypto.createHash('sha256').update('synthetic@example.test').digest('hex');
b.identity.acceptReturnMatch({emailHash:digest,sessionId:b.session.getSessionId()});b.window.location.pathname='/success';
assert.equal(b.purchase.trackVerifiedPurchase({orderId:'pi_synthetic',amount:45,contentIds:['original']}),true);
assert.ok(b.window.fbq.queue.some(x=>x[0]==='init'&&x[2].em===digest));
assert.ok(b.window.fbq.queue.some(x=>x[0]==='track'&&x[1]==='Purchase'&&x[3].eventID==='order_pi_synthetic'));
assert.equal(b.purchase.trackVerifiedPurchase({orderId:'pi_synthetic',amount:45,contentIds:['original']}),true);
assert.equal(b.window.fbq.queue.filter(x=>x[1]==='Purchase').length,1);
b.window.navigator.globalPrivacyControl=true;assert.equal(b.fb.fbTrack('ViewContent'),false);
const kv=new Map(), vendor=[], diag=[];let failRevoke=false;
const grant='a'.repeat(64),env={VERCEL:'1',VERCEL_ENV:'production',KV_REST_API_URL:'https://kv.invalid',KV_REST_API_TOKEN:'synthetic',NEXT_PUBLIC_META_PIXEL_ID:'1947838263296973',META_CAPI_ACCESS_TOKEN:'wrong-generic-synthetic'};
const ctx=vm.createContext({console,URL,AbortSignal,process:{env},fetch:async(url,o)=>{
 if(url==='https://kv.invalid') {const [cmd,key,value]=JSON.parse(o.body);if(cmd==='GET')return {ok:true,json:async()=>({result:kv.get(key)||null})};if(cmd==='SET'){kv.set(key,value);return {ok:true,json:async()=>({result:'OK'})};}if(cmd==='DEL'){if(failRevoke)return {ok:false,json:async()=>({error:'synthetic failure'})};kv.delete(key);return {ok:true,json:async()=>({result:1})};}}
 if(url.startsWith('https://kv.invalid/set/')) {diag.push(JSON.parse(o.body));return {ok:true};}
 if(url.startsWith('https://graph.facebook.com/')){vendor.push({url,body:JSON.parse(o.body)});return {ok:true,status:200,json:async()=>({events_received:1})};}
 throw Error('Blocked all other network');
}});
const load=await modules(ctx);const capi=await load('lib/metaCapi.js'),consent=await load('lib/metaConsentServer.js'),match=await load('lib/metaReturnIdentity.js');
const req={cookies:{'veil-meta-ad-pref':'allow','veil-meta-ad-grant':grant,_fbp:'fb.1.1596403881668.1116446470',_fbc:'fb.1.'+Date.now()+'.SyntheticClick123'},headers:{host:'veilpuff.com','user-agent':'test-agent','x-vercel-forwarded-for':'8.8.8.8','x-veil-checkout-session':'test-session'}};
assert.equal(capi.getBrowserContext({headers:{}}).consentGrant,undefined);
assert.equal(capi.getBrowserContext({...req,headers:{...req.headers,'sec-gpc':'1'}}).consentGrant,undefined);
const userData=capi.buildUserData(capi.getBrowserContext(req),{email:'Synthetic@example.test',externalId:'test-session'});
assert.equal(userData.em,digest);assert.equal(userData.external_id,'test-session');
const payload={eventName:'Purchase',eventId:'order_pi_synthetic',eventSourceUrl:'https://veilpuff.com/checkout?session_id=private#frag',userData,customData:{value:45,content_ids:['original']},consentGrant:consent.requestGrant(req)};
assert.equal((await capi.sendCapiEvent(payload)).consentBlocked,true);assert.equal(vendor.length,0);
kv.set('veil:meta-consent:'+grant,'explicit');
assert.match((await capi.sendCapiEvent(payload)).error,/New dataset access token/);assert.equal(vendor.length,0);
env.META_CAPI_ACCESS_TOKEN_1947838263296973='dataset-synthetic';
assert.equal((await capi.sendCapiEvent(payload)).ok,true);
assert.equal(vendor[0].body.data[0].event_source_url,'https://veilpuff.com/checkout');
assert.equal(vendor[0].body.data[0].user_data.em,digest);
assert.equal(vendor[0].body.data[0].user_data.external_id,'test-session');
assert.ok(diag[0].presence.email&&diag[0].presence.externalId);assert.ok(!JSON.stringify(diag).includes(digest));
const purchase=await load('lib/metaPurchase.js');
const paidOrder={status:'paid',id:'pi_synthetic_normalized',amount:45,createdAt:'2026-12-31T18:00:00Z',email:' Buyer@Example.TEST ',shipping:{name:'Valéry O’Neil',city:'St. Louis',state:'MO',zip:'63101-1234',address:'123 Never Sent Lane',apt:'Private Suite',phone:'(650) 555-1212'},items:[{id:'original',price:45,quantity:1}]};
const expected=v=>crypto.createHash('sha256').update(v).digest('hex');
const paidMeta=purchase.initialMetaRecord({orderId:paidOrder.id,eventId:'evt_verified',url:'https://veilpuff.com/checkout?discount=secret',browser:capi.getBrowserContext(req),sessionId:'test-session'});
assert.equal((await purchase.sendOrderPurchase({...paidOrder,status:'refunded'},paidMeta)).consentBlocked,true);
assert.equal(vendor.length,1);
const sent=await purchase.sendOrderPurchase(paidOrder,paidMeta);assert.equal(sent.sent,true);
const purchaseBody=vendor[1].body.data[0],data=purchaseBody.user_data;
for(const [key,value] of Object.entries({em:'buyer@example.test',ph:'16505551212',fn:'valéry',ln:'oneil',ct:'stlouis',st:'mo',zp:'63101',country:'us'}))assert.equal(data[key],expected(value),key);
assert.equal(data.fbp,req.cookies._fbp);assert.equal(data.fbc,req.cookies._fbc);assert.equal(data.client_ip_address,'8.8.8.8');assert.equal(data.client_user_agent,'test-agent');assert.equal(data.external_id,'test-session');
assert.equal(purchaseBody.event_name,'Purchase');assert.equal(purchaseBody.event_id,'evt_verified');assert.equal(purchaseBody.event_time,Math.floor(Date.parse(paidOrder.createdAt)/1000));assert.equal(purchaseBody.event_source_url,'https://veilpuff.com/checkout');assert.equal(purchaseBody.custom_data.order_id,'pi_synthetic_normalized');assert.equal(purchaseBody.custom_data.value,45);assert.equal(purchaseBody.custom_data.currency,'USD');
assert.ok(!JSON.stringify(purchaseBody).includes('Never Sent Lane'));assert.ok(!JSON.stringify(purchaseBody).includes('Private Suite'));assert.ok(!JSON.stringify(purchaseBody).includes('Buyer@Example.TEST'));
assert.equal(diag[1].presence.zip,true);assert.ok(!JSON.stringify(diag).includes(data.fn));assert.ok(!JSON.stringify(diag).includes(data.client_ip_address));assert.ok(!JSON.stringify(diag).includes(data.fbc));
const ambiguous=capi.buildPaidOrderUserData({clientIp:'192.168.0.1',userAgent:'test-agent',fbp:'garbage',fbc:'garbage'},{email:'bad@',shipping:{name:'Dr. Mary Jane Example',city:'Unknown',state:'ZZ',zip:'bad',phone:'1234'}},'not an opaque session');
for(const key of ['em','fn','ln','ct','st','zp','country','ph','fbp','fbc','client_ip_address','external_id'])assert.equal(ambiguous[key],undefined,key);
const funnel=capi.getRequestUserData(req,{email:'buyer@example.test',shipping:paidOrder.shipping,firstName:'Mary',lastName:'Smith',externalId:'test-session'});assert.equal(funnel.fn,undefined);assert.equal(funnel.zp,undefined);

const pending={sessionId:'test-session',browser:{consentGrant:consent.requestGrant(req)}};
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
assert.equal(await consent.activeGrant(consent.requestGrant(req)),true); // failed KV deletion; keep cookie for retry
failRevoke=false;
res=responseFixture();await privacy(reqPrivacy,res);
assert.equal(res.code,200);
assert.ok(res.headers['Set-Cookie'].some(c=>c.includes('veil-meta-ad-grant=;')&&c.includes('HttpOnly')&&c.includes('Max-Age=0')));

assert.equal((await capi.sendCapiEvent(payload)).consentBlocked,true);assert.equal(vendor.length,2);
assert.equal(await match.verifiedReturnMatch(req,pending,'synthetic@example.test'),null);
env.VERCEL_ENV='preview';
assert.equal((await capi.sendCapiEvent(payload)).consentBlocked,true);assert.equal(vendor.length,2);
res=responseFixture();await privacy({...reqPrivacy,body:{allow:true}},res);assert.equal(res.data.allow,false);
env.VERCEL_ENV='production';
const regionalReq={...reqPrivacy,cookies:{},body:{mode:'auto'},headers:{...reqPrivacy.headers,'x-vercel-ip-country':'US','x-vercel-ip-country-region':'CA'}};
res=responseFixture();await privacy(regionalReq,res);assert.equal(res.data.allow,false);
env.META_ADS_US_OPT_OUT_REGIONS='CA,INVALID';
res=responseFixture();await privacy({...regionalReq,headers:{...regionalReq.headers,'x-vercel-ip-country':'GB'}},res);assert.equal(res.data.allow,false);
res=responseFixture();await privacy({...regionalReq,headers:{...regionalReq.headers,'sec-gpc':'1'}},res);assert.equal(res.data.permission,'deny');
res=responseFixture();await privacy(regionalReq,res);assert.equal(res.data.permission,'regional');
const regionalId=res.headers['Set-Cookie'].find(c=>c.startsWith('veil-meta-ad-grant=')).split(';')[0].split('=')[1];
const reg={...regionalReq,cookies:{'veil-meta-ad-pref':'regional','veil-meta-ad-grant':regionalId}};
assert.equal(await consent.activeGrant(consent.requestGrant(reg)),true);
assert.equal(await consent.activeGrant(consent.requestGrant({...reg,cookies:{...reg.cookies,'veil-meta-ad-pref':'allow'}})),false);
assert.equal(consent.requestGrant({...reg,headers:{...reg.headers,'x-vercel-ip-country-region':'NY'}}),null);
assert.equal(consent.eligibleRegion({...regionalReq,headers:{host:'veilpuff.com'},body:{mode:'auto',country:'US',region:'CA'}}),null);
assert.equal(consent.eligibleRegion({...regionalReq,headers:{...regionalReq.headers,'x-vercel-ip-country-region':undefined}}),null);
env.META_ADS_US_OPT_OUT_REGIONS='ALL_US';
const missingState={...regionalReq,headers:{...regionalReq.headers,'x-vercel-ip-country-region':undefined}};
res=responseFixture();await privacy(missingState,res);assert.equal(res.data.permission,'regional');
res=responseFixture();await privacy({...missingState,headers:{...missingState.headers,'x-vercel-ip-country':undefined}},res);assert.equal(res.data.allow,false);
res=responseFixture();await privacy({...missingState,headers:{...missingState.headers,'sec-gpc':'1'}},res);assert.equal(res.data.permission,'deny');
env.META_ADS_US_OPT_OUT_REGIONS='';assert.equal(await consent.activeGrant(consent.requestGrant(reg)),false);
b=await browserFixture(true);b.window.location.hostname='preview.vercel.app';assert.equal(await b.consent.ensureAdsPreference(),false);assert.equal(b.fb.fbTrack('PageView'),false);
console.log('PASS synthetic Meta consent, policy, preview, identity, dedupe, paid enrichment, diagnostic and URL safety.');
