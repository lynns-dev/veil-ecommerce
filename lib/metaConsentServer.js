import crypto from 'crypto';
import { META_PREF, META_GRANT } from './metaConsent';
export const GRANT_SECONDS=7*24*60*60;
const DENY_SECONDS=365*24*60*60;
const valid=id=>typeof id==='string'&&/^[a-f0-9]{64}$/.test(id);
const key=id=>'veil:meta-consent:'+id;
const proof=(id,basis)=>crypto.createHash('sha256').update(id+'|'+basis).digest('hex');
const states=new Set('AL AK AZ AR CA CO CT DE FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY DC'.split(' '));
export function productionMeasurement(){return process.env.VERCEL==='1'&&process.env.VERCEL_ENV==='production';}
function productionHost(req){return ['veilpuff.com','www.veilpuff.com'].includes(req?.headers?.host);}
function configuredRegions(){return new Set(String(process.env.META_ADS_US_OPT_OUT_REGIONS||'').split(',').map(x=>x.trim().toUpperCase()).filter(x=>states.has(x)||x==='ALL_US'));}
export function eligibleRegion(req){
  // Only trusted Vercel headers; no client form/body/query geographic input.
  if(!productionMeasurement()||!productionHost(req)||String(req?.headers?.['x-vercel-ip-country']||'')!=='US')return null;
  const region=String(req?.headers?.['x-vercel-ip-country-region']||'').toUpperCase();
  const approved=configuredRegions();if(approved.has('ALL_US'))return 'ALL_US';return approved.has(region)?region:null;
}
export function privacySignal(req){return String(req?.headers?.['sec-gpc']||'')==='1'||String(req?.headers?.dnt||'')==='1';}
export function requestGrant(req){
  const c=req?.cookies||{};
  if(!productionMeasurement()||!productionHost(req)||privacySignal(req)||!valid(c[META_GRANT]))return null;
  const region=eligibleRegion(req);const basis=c[META_PREF]==='allow'?'explicit':c[META_PREF]==='regional'&&region?'regional:'+region:null;
  return basis?c[META_GRANT]+'.'+proof(c[META_GRANT],basis):null;
}
async function kv(command){
  if(!process.env.KV_REST_API_URL||!process.env.KV_REST_API_TOKEN)throw new Error('Advertising preference unavailable');
  const r=await fetch(process.env.KV_REST_API_URL,{method:'POST',headers:{Authorization:'Bearer '+process.env.KV_REST_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(2000)});
  const data=await r.json();if(!r.ok||data.error)throw new Error('Advertising preference unavailable');return data.result;
}
export async function grantPermission(id){
  if(!productionMeasurement()||!valid(id))return null;
  try{const basis=await kv(['GET',key(id)]);if(basis==='explicit')return basis;if(typeof basis==='string'&&basis.startsWith('regional:')&&configuredRegions().has(basis.slice(9)))return basis;return null;}catch{return null;}
}
export async function activeGrant(ref){
  if(typeof ref!=='string')return false;
  const [id,check,...extra]=ref.split('.');if(extra.length||!valid(id)||!valid(check))return false;
  const basis=await grantPermission(id);return !!basis&&proof(id,basis)===check;
}
export async function revokeGrant(id){if(valid(id))await kv(['DEL',key(id)]);}
export async function newGrant(basis='explicit'){const id=crypto.randomBytes(32).toString('hex');if(await kv(['SET',key(id),basis,'EX',GRANT_SECONDS])!=='OK')throw new Error('Advertising preference unavailable');return id;}
export function preferenceCookies(permission,grant){
  const allow=permission==='allow'||permission==='regional';const attrs='; Path=/; SameSite=Lax; Secure; Max-Age=';
  return [META_PREF+'='+permission+attrs+(permission==='deny'?DENY_SECONDS:allow?GRANT_SECONDS:0),META_GRANT+'='+(allow?grant:'')+'; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age='+(allow?GRANT_SECONDS:0)];
}
