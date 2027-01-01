// Only retain the shopper's current explicitly provided advertising identity
// in document memory. Never read legacy persistent contacts or keep an old
// shopper's email/phone after a changed identity or opt-out.
import { browserAdsAllowed } from './metaConsent';
import { getSessionId } from './session';
const KEY = 'veil-identity';
let identity = {email:'', phone:''};
let verifiedEmailHash='';
let verifiedAt=0;
function removeLegacy() { try { window.localStorage.removeItem(KEY); } catch {} }
function normalizeEmail(email) { const v=String(email||'').trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)?v:''; }
function normalizePhone(phone) { const digits=String(phone||'').replace(/\D/g,'');return digits.length===10?'1'+digits:digits.length===11?digits:''; }
export function getIdentity() {
  if(typeof window==='undefined') return {email:'',phone:''};
  removeLegacy();
  if(!browserAdsAllowed()) clearIdentity();
  return {...identity};
}
export function rememberIdentity({email,phone}={}) {
  removeLegacy();
  if(!browserAdsAllowed()) return clearIdentity();
  verifiedEmailHash=''; verifiedAt=0;
  identity={email:normalizeEmail(email),phone:normalizePhone(phone)};
  return {...identity};
}
export function acceptReturnMatch(match) {
  clearIdentity();
  if(browserAdsAllowed() && /^[a-f0-9]{64}$/.test(match?.emailHash||'') && match.sessionId===getSessionId()) {verifiedEmailHash=match.emailHash;verifiedAt=Date.now();}
}
export function currentMatchEmail() {
  const {email}=getIdentity();
  return email || (Date.now()-verifiedAt<60000 ? verifiedEmailHash : '');
}
export function clearIdentity() { identity={email:'',phone:''};verifiedEmailHash='';verifiedAt=0;removeLegacy();return {...identity}; }
