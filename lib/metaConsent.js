// Advertising permissions are separate from checkout and first-party analytics.
export const META_PREF = 'veil-meta-ad-pref';
export const META_GRANT = 'veil-meta-ad-grant';
export const META_PREF_EVENT = 'veil-meta-preference-changed';
const productionHosts=['veilpuff.com','www.veilpuff.com'];
export function browserProductionHost() {return typeof window!=='undefined' && productionHosts.includes(window.location.hostname);}
export function browserPrivacySignal() {
  if (typeof window === 'undefined') return true;
  return window.navigator?.globalPrivacyControl === true || window.navigator?.doNotTrack === '1' || window.doNotTrack === '1';
}
function cookiePreference(){try{const pref=document.cookie.split(';').map(v=>v.trim()).find(v=>v.startsWith(META_PREF+'='));return pref?.split('=')[1]||'unknown';}catch{return 'unknown';}}
let verifiedPermission='unknown',inFlight=null,denyPending=false;
export function browserAdsPreference(){if(denyPending||browserPrivacySignal()||cookiePreference()==='deny')return 'deny';return cookiePreference()===verifiedPermission?verifiedPermission:'unknown';}
export function browserAdsAllowed(){return browserProductionHost()&&['allow','regional'].includes(browserAdsPreference());}
export function browserHasAllowedCookie(){return ['allow','regional'].includes(cookiePreference());}
async function requestPreference(mode){
  try{
    const response=await fetch('/api/meta/privacy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(['auto','existing'].includes(mode)?{mode}:{allow:mode==='allow'}),...(typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(2500)}:{})});
    if(!response.ok)throw new Error('Your advertising preference could not be saved. Please try again.');
    const result=await response.json();
    verifiedPermission=['allow','regional','deny'].includes(result.permission)?result.permission:'unknown';
    if(mode==='allow'&&verifiedPermission==='allow')denyPending=false;
    window.dispatchEvent(new Event(META_PREF_EVENT));
  }catch(error){verifiedPermission='unknown';window.dispatchEvent(new Event(META_PREF_EVENT));throw error;}
  return browserAdsAllowed();
}
export async function ensureAdsPreference(existingOnly=false){
  if(!browserProductionHost())return false;
  if(inFlight)return inFlight;
  if(browserPrivacySignal()||cookiePreference()==='deny'){
    verifiedPermission='deny';inFlight=requestPreference('deny').finally(()=>{inFlight=null;});return inFlight;
  }
  if(existingOnly&&!browserHasAllowedCookie())return false;
  inFlight=requestPreference(existingOnly?'existing':'auto').finally(()=>{inFlight=null;});return inFlight;
}
export async function updateAdsPreference(allow){
  if(!browserProductionHost()||(allow&&browserPrivacySignal()))return false;
  if(!allow){denyPending=true;verifiedPermission='deny';try{document.cookie=META_PREF+'=deny; Path=/; SameSite=Lax; Secure; Max-Age=31536000';}catch{}window.dispatchEvent(new Event(META_PREF_EVENT));}
  if(inFlight)try{await inFlight;}catch{}
  return requestPreference(allow?'allow':'deny');
}
