import { safeMetaBrowserUrl,safeMetaEventName,safeMetaProductEvent,safeMetaParams } from './metaSafety';
import { getIdentity, clearIdentity, currentMatchEmail } from './identity';
import { getSessionId } from './session';
import { browserAdsAllowed, browserPrivacySignal, browserHasAllowedCookie, updateAdsPreference, META_PREF_EVENT } from './metaConsent';
let initializedPixel, matchedEmail='', identityChanged=false, consentRevoked=false, listening=false;
export function generateEventId() {return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2,10)}`;}
function configuredPixel() { const v=String(process.env.NEXT_PUBLIC_META_PIXEL_ID||'').replace(/^[\s'"]+|[\s'"]+$/g,''); return /^\d+$/.test(v)?v:''; }
function isStorefront() {
  if(typeof window==='undefined') return false;
  // Do not send provider session/authorization query tokens. Verified paid
  // conversions are fired from the clean /success route only.
  return safeMetaBrowserUrl(window.location);
}
export function metaPreferenceRequiresReload() { return consentRevoked || identityChanged; }
export function revokePixel() {
  clearIdentity();
  if(typeof window !== 'undefined' && typeof window.fbq==='function' && !consentRevoked) {
    consentRevoked=true; try {window.fbq('consent','revoke');} catch {}
  }
}
function installPrivacyListener() {
  if(listening || typeof window==='undefined') return; listening=true;
  const guard=()=>{ if(!browserAdsAllowed()) revokePixel(); if(browserPrivacySignal()&&browserHasAllowedCookie()) updateAdsPreference(false).catch(()=>{}); };
  window.addEventListener(META_PREF_EVENT,guard);
  window.addEventListener('focus',guard);
  if(browserPrivacySignal() && browserHasAllowedCookie()) updateAdsPreference(false).catch(()=>{});
}
export function loadPixel(pixelId=configuredPixel()) {
  installPrivacyListener();
  if(!isStorefront()){if(initializedPixel)revokePixel();return false;}
  if(!/^\d+$/.test(pixelId||''))return false;
  if(!browserAdsAllowed() || identityChanged || consentRevoked) { revokePixel(); return false; }
  if(typeof window.fbq!=='function') {
    const n=function(){n.callMethod?n.callMethod.apply(n,arguments):n.queue.push(arguments);};
    window.fbq=n;if(!window._fbq)window._fbq=n;n.push=n;n.loaded=true;n.version='2.0';n.queue=[];initializedPixel=undefined;
  }
  if(initializedPixel!==pixelId) {window.fbq('set','autoConfig',false,pixelId);window.fbq('init',pixelId,{});initializedPixel=pixelId;}
  if(!document.querySelector('script[src="https://connect.facebook.net/en_US/fbevents.js"]') && !window.fbq.callMethod) {
    const script=document.createElement('script');script.async=true;script.src='https://connect.facebook.net/en_US/fbevents.js';document.head.appendChild(script);
  }
  return true;
}
// The SDK accepts the second init only while manual match data was empty.
// Add the verified/current email and same session ID together. Never insert
// external_id first, which would prevent the later email upgrade.
export function refreshPixelIdentity(pixelId=configuredPixel()) {
  const {phone}=getIdentity();
  const email=currentMatchEmail();
  if(matchedEmail && email!==matchedEmail){identityChanged=true;revokePixel();return false;}
  if(!loadPixel(pixelId))return false;
  if(!matchedEmail && email){
    const externalId=getSessionId();
    window.fbq('init',initializedPixel,{em:email,...(phone?{ph:phone}:{}),...(externalId?{external_id:externalId}:{})});
    matchedEmail=email;
  }
  return true;
}
export function fbTrack(eventName,params,eventId) {
  if(!safeMetaEventName(eventName)||!safeMetaProductEvent(eventName,params)||!refreshPixelIdentity())return false;
  params=safeMetaParams(params);
  if(eventId)window.fbq('track',eventName,params||{},{eventID:eventId});
  else window.fbq('track',eventName,params||{});return true;
}
