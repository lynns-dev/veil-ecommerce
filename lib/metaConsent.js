// Advertising consent is strictly separate from checkout and first-party analytics.
export const META_PREF = 'veil-meta-ad-pref';
export const META_GRANT = 'veil-meta-ad-grant';
export const META_PREF_EVENT = 'veil-meta-preference-changed';
export function browserPrivacySignal() {
  if (typeof window === 'undefined') return true;
  return window.navigator?.globalPrivacyControl === true || window.navigator?.doNotTrack === '1' || window.doNotTrack === '1';
}
export function browserAdsPreference() {
  if(browserPrivacySignal()) return "deny";
  try {
    const pref=document.cookie.split(";").map(v=>v.trim()).find(v=>v.startsWith(META_PREF+"="));
    return pref===META_PREF+"=allow"?"allow":pref===META_PREF+"=deny"?"deny":"unknown";
  } catch { return "unknown"; }
}
export function firstVisitPreferenceRoute(path) {
  return !["/admin","/checkout","/offer","/switch-to-veil","/birthday","/stripe-return","/amazon-pay","/afterpay","/success","/unsubscribe","/privacy"].some(prefix => (path||"/").startsWith(prefix));
}
export function showFirstVisitPreference(path) {return firstVisitPreferenceRoute(path) && browserAdsPreference()==="unknown";}
export function browserAdsAllowed() {
  if (browserPrivacySignal()) return false;
  try { return document.cookie.split(';').some(v => v.trim() === META_PREF + '=allow'); } catch { return false; }
}
export function browserHasAllowedCookie() {
  try { return document.cookie.split(';').some(v => v.trim() === META_PREF + '=allow'); } catch { return false; }
}
export async function updateAdsPreference(allow) {
  if (typeof window === 'undefined') return false;
  if (allow && browserPrivacySignal()) return false;
  // Suppress browser tracking immediately while revocation is being stored.
  if (!allow) {
    try { document.cookie = META_PREF + '=deny; Path=/; SameSite=Lax; Secure; Max-Age=604800'; } catch {}
    window.dispatchEvent(new Event(META_PREF_EVENT));
  }
  const response = await fetch('/api/meta/privacy', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ allow: allow === true }) });
  if (!response.ok) throw new Error('Your advertising preference could not be saved. Please try again.');
  window.dispatchEvent(new Event(META_PREF_EVENT));
  return browserAdsAllowed();
}
