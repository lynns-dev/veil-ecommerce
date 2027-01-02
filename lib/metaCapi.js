import { ordinaryMetaPath,safeMetaEventName,safeMetaProductEvent,safeMetaParams } from './metaSafety';
// Meta Conversions API — server-side event sends, paired with the browser
// Pixel (lib/fbPixel.js) via a shared event_id so Meta dedupes a pixel+CAPI
// pair instead of double-counting. Wired into pages/api/track/event.js
// (AddToCart, InitiateCheckout) and lib/orderFulfillment.js (Purchase).

import crypto from 'crypto';
import { isIP } from 'net';
import { parseFbc,isLiveClick } from './metaClickId';
import { activeGrant, requestGrant } from './metaConsentServer';

// Meta retires Marketing API versions on a schedule (v19.0, which this used
// to call, was retired Feb 2025; everything before v24.0 on June 9, 2026),
// and a call to a retired version can be rejected outright — silently
// losing every server-side event. Overridable with META_GRAPH_API_VERSION
// so the next bump doesn't need a code change; check
// developers.facebook.com/docs/graph-api/changelog/versions.
export const GRAPH_VERSION = process.env.META_GRAPH_API_VERSION || 'v25.0';

// Last accepted / last failed send, kept in KV so admin's dashboard can
// show whether Meta is actually receiving server events (Events Manager's
// "data freshness" goes blank when it isn't). Best-effort: a KV hiccup
// never affects the event send itself.
function rawMetaAccessToken() {
  // Never reuse the old dataset credential during this pixel migration.
  return String(String(process.env.NEXT_PUBLIC_META_PIXEL_ID || '').trim() === '1947838263296973'
    ? process.env.META_CAPI_ACCESS_TOKEN_1947838263296973 || '' : process.env.META_CAPI_ACCESS_TOKEN || '');
}

const STATUS_KEY = { ok: 'meta_capi:last_ok', error: 'meta_capi:last_error' };

async function recordStatus(kind, payload) {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  if (!url || !token) return;
  try {
    await fetch(`${url}/set/${STATUS_KEY[kind]}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...payload, at: new Date().toISOString(), graphVersion: GRAPH_VERSION }),
    });
  } catch {
    // best-effort — see above
  }
}

export async function getCapiStatus() {
  const url = process.env.KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN;
  const read = async (key) => {
    if (!url || !token) return null;
    try {
      const res = await fetch(`${url}/get/${key}`, { headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json();
      return data.result ? JSON.parse(data.result) : null;
    } catch {
      return null;
    }
  };
  const [lastOk, lastError] = await Promise.all([read(STATUS_KEY.ok), read(STATUS_KEY.error)]);
  return {
    configured: Boolean(process.env.NEXT_PUBLIC_META_PIXEL_ID && rawMetaAccessToken()),
    graphVersion: GRAPH_VERSION,
    testMode: Boolean(process.env.META_CAPI_TEST_EVENT_CODE),
    lastOk,
    lastError,
  };
}

// Meta's own match-quality guidance: hash email/phone (lowercased/trimmed
// first — an unnormalized value hashes to a different digest and simply
// fails to match), never external_id (Events Manager explicitly flags it
// as "Not hashed — no hash required" since it's already a random,
// non-PII per-session id, not something identifying on its own).
function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hashEmail(email) {
  const normalized=typeof email==='string'?email.trim().toLowerCase():'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) return undefined;
  return sha256(normalized);
}

// Valid already-submitted phone only (no new collection).
function hashPhone(phone) {
  if(typeof phone!=='string'||!/^\+?[0-9 ().-]+$/.test(phone.trim()))return undefined;
  let digits=phone.replace(/\D/g,'');
  if(digits.length===10&&/^[2-9]\d{2}[2-9]\d{6}$/.test(digits))digits='1'+digits;
  else if(/^1[2-9]\d{2}[2-9]\d{6}$/.test(digits)){}
  else if(phone.trim().startsWith('+')&&/^[2-9]\d{7,14}$/.test(digits)){}
  else return undefined;
  return sha256(digits);
}
const domesticStates=new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR'.split(' '));
function cleanName(value){
  if(typeof value!=='string'||!/^\p{L}[\p{L}\p{M}'’.-]*(?:\s+[\p{L}\p{M}'’.-]+)*$/u.test(value.trim())||value.length>120)return undefined;
  const normalized=value.trim().normalize('NFC').toLowerCase().replace(/['’.-]/g,'').replace(/\s+/g,' ');
  if(!normalized||/^(?:mr|mrs|ms|miss|dr|jr|sr|ii|iii|iv|unknown|none|test|n\/?a)$/i.test(normalized))return undefined;return normalized;
}
function paidShippingMatch(shipping){
  if(!shipping||typeof shipping!=='object')return {};
  let first=cleanName(shipping.firstName),last=cleanName(shipping.lastName);
  if(!first&&!last&&typeof shipping.name==='string'){const parts=shipping.name.trim().split(/\s+/);if(parts.length===2){const a=cleanName(parts[0]),b=cleanName(parts[1]);if(a&&b){first=a;last=b;}}}
  const rawState=typeof shipping.state==='string'?shipping.state.trim().toUpperCase():'';
  const state=domesticStates.has(rawState)?rawState.toLowerCase():null;
  const zip=typeof shipping.zip==='string'&&/^\d{5}(?:-\d{4})?$/.test(shipping.zip.trim())?shipping.zip.trim().slice(0,5):null;
  const explicit=typeof shipping.country==='string'?shipping.country.trim().toUpperCase():'';
  const prZip=zip&&/^00[679]/.test(zip),coherent=state&&zip&&((state==='pr')===Boolean(prZip));
  const country=coherent&&(!explicit||explicit==='US'||(explicit==='PR'&&state==='pr'))?(state==='pr'?'pr':'us'):null;
  const city=typeof shipping.city==='string'&&shipping.city.length<=120&&/^[\p{L}\p{M} .'-]+$/u.test(shipping.city.trim())?shipping.city.normalize('NFC').toLowerCase().replace(/[\s.'-]/g,''):null;
  return {...(first?{fn:sha256(first)}:{}),...(last?{ln:sha256(last)}:{}),...(country?{st:sha256(state),zp:sha256(zip),country:sha256(country),...(city?{ct:sha256(city)}:{})}:{})};
}
// Strips the wrappers proxies add — [::1]:443 brackets-and-port, a %eth0
// zone id — and unwraps IPv4-mapped IPv6 (::ffff:1.2.3.4), which is an IPv4
// address wearing a colon and must not be mistaken for a real IPv6 one.
function normalizeIp(raw) {
  let ip = String(raw || '').trim();
  const bracketed = ip.match(/^\[(.+)\](?::\d+)?$/);
  if (bracketed) ip = bracketed[1];
  // A bare "1.2.3.4:5678" — an IPv6 address has more than one colon, so a
  // single one here is always a port.
  else if ((ip.match(/:/g) || []).length === 1 && ip.includes('.')) ip = ip.split(':')[0];
  ip = ip.split('%')[0];
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  return mapped ? mapped[1] : ip;
}

// Use only original browser evidence from Vercel's reserved edge headers.
function browserIp(raw){
  const ip=normalizeIp(raw),version=isIP(ip);
  if(version===6&&!/^(::|fe[89ab]|f[cd]|ff)/i.test(ip))return ip;
  if(version===4&&!/^(0\.|10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|22[4-9]\.|23\d\.|24\d\.|25\d\.)/.test(ip))return ip;
  return undefined;
}
function pickClientIp(req){for(const key of ['x-vercel-forwarded-for','x-forwarded-for','x-real-ip']){const raw=req?.headers?.[key];if(typeof raw!=='string')continue;const candidate=browserIp(raw.split(',')[0]);if(candidate)return candidate;}return undefined;}
function validFbp(raw){return typeof raw==='string'&&/^fb\.\d+\.\d{10,13}\.\d{1,30}$/.test(raw)?raw:undefined;}
function validFbc(raw){const f=parseFbc(raw);return f&&isLiveClick(f.at)?raw:undefined;}
function validUa(raw){return typeof raw==='string'&&raw.length<=1024&&raw.trim()&&!/[\x00-\x1f\x7f]/.test(raw)?raw:undefined;}
function validExternal(raw){return typeof raw==='string'&&/^[a-z0-9]+-[a-z0-9]+$/i.test(raw)&&raw.length<=128?raw:undefined;}
export function getBrowserContext(req){
 const cookies=req?.cookies||{},consentGrant=requestGrant(req);if(!consentGrant)return {};
 return {consentGrant,clientIp:pickClientIp(req),userAgent:validUa(req?.headers?.['user-agent']),fbp:validFbp(cookies._fbp),fbc:validFbc(cookies._fbc)};
}
// email/phone/externalId are optional — pass whatever's actually known at
// the call site (e.g. Purchase has them, a bare AddToCart usually doesn't)
// and this only includes the fields it actually got.
export function buildUserData(browser,{email,phone,externalId}={}){
 const em=hashEmail(email),ph=hashPhone(phone),ip=browserIp(browser?.clientIp),ua=validUa(browser?.userAgent),fbp=validFbp(browser?.fbp),fbc=validFbc(browser?.fbc),external=validExternal(externalId);
 return {...(ip?{client_ip_address:ip}:{}),...(ua?{client_user_agent:ua}:{}),...(fbp?{fbp}:{}),...(fbc?{fbc}:{}),...(em?{em}:{}),...(ph?{ph}:{}),...(external?{external_id:external}:{})};
}
// Confirmed paid-order shipping only; funnel calls cannot inject it.
export function buildPaidOrderUserData(browser,order,externalId){return {...buildUserData(browser,{email:order?.email,phone:order?.shipping?.phone,externalId}),...paidShippingMatch(order?.shipping)};}
export function getRequestUserData(req, identifiers) {
  return buildUserData(getBrowserContext(req), identifiers);
}

// Resolves to { ok, error } and never throws. eventTime (unix seconds)
// defaults to now; a resend passes the original purchase time instead —
// Meta rejects website events older than 7 days. actionSource defaults to
// 'website'; a backfill of orders saved without browser data uses 'other'
// (see lib/metaPurchase.js).
export async function sendCapiEvent({ eventName, eventId, eventSourceUrl, userData, customData, eventTime, actionSource = 'website', consentGrant }) {
  if (!(await activeGrant(consentGrant))) return { ok:false, disabled:true, consentBlocked:true, error:'Advertising permission unavailable or revoked.' };
  // Never include payment return tokens, query parameters, or URL fragments.
  try { const u=new URL(eventSourceUrl); eventSourceUrl=['veilpuff.com','www.veilpuff.com'].includes(u.hostname) && u.protocol==='https:' && ordinaryMetaPath(u.pathname) ? u.origin+u.pathname : undefined; } catch { eventSourceUrl=undefined; }
  if(actionSource!=='website'||!safeMetaEventName(eventName)||!safeMetaProductEvent(eventName,customData)||!eventSourceUrl)return {ok:false,disabled:true,consentBlocked:true,error:'Unreviewed advertising event source.'};
  customData=safeMetaParams(customData);
  const presence={email:Boolean(userData?.em),externalId:Boolean(userData?.external_id),phone:Boolean(userData?.ph),firstName:Boolean(userData?.fn),lastName:Boolean(userData?.ln),city:Boolean(userData?.ct),state:Boolean(userData?.st),zip:Boolean(userData?.zp),country:Boolean(userData?.country),fbp:Boolean(userData?.fbp),fbc:Boolean(userData?.fbc),ip:Boolean(userData?.client_ip_address),userAgent:Boolean(userData?.client_user_agent)};
  if(actionSource==='website' && (!eventSourceUrl || !userData?.client_user_agent)) return {ok:false,disabled:true,error:'Missing verified website event context.'};

  const pixelId = process.env.NEXT_PUBLIC_META_PIXEL_ID;
  const accessToken = rawMetaAccessToken().trim();
  if (pixelId === '1947838263296973' && !accessToken) return { ok: false, disabled: true, error: 'New dataset access token is not configured.' };
  if (!pixelId || !accessToken) {
    console.error('NEXT_PUBLIC_META_PIXEL_ID / META_CAPI_ACCESS_TOKEN are not set — skipping CAPI event.');
    await recordStatus('error', { eventName, error: 'NEXT_PUBLIC_META_PIXEL_ID / META_CAPI_ACCESS_TOKEN are not set.' });
    return { ok: false, error: 'NEXT_PUBLIC_META_PIXEL_ID / META_CAPI_ACCESS_TOKEN are not set.' };
  }

  const body = {
    data: [
      {
        event_name: eventName,
        event_time: eventTime || Math.floor(Date.now() / 1000),
        event_id: eventId,
        action_source: actionSource,
        ...(eventSourceUrl ? { event_source_url: eventSourceUrl } : {}),
        user_data: userData,
        custom_data: customData,
      },
    ],
  };
  const testEventCode = process.env.META_CAPI_TEST_EVENT_CODE;
  if (testEventCode) body.test_event_code = testEventCode;

  try {
    const res = await fetch(`https://graph.facebook.com/${GRAPH_VERSION}/${pixelId}/events?access_token=${accessToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    let received=0;
    try {received=Number((await res.json())?.events_received)||0;} catch {}
    if (!res.ok || received<1) {
      // Vendor response bodies can echo submitted identifiers/URLs.
      const message=res.ok?'Meta CAPI did not report an accepted event.':'Meta CAPI request rejected (HTTP '+res.status+').';
      await recordStatus('error',{eventName,status:res.status,error:message,presence});
      return {ok:false,error:message};

    }
    await recordStatus('ok', { eventName, presence });
    return { ok: true };
  } catch (err) {
    await recordStatus('error',{eventName,error:'Meta CAPI network request failed.',presence});
    return {ok:false,error:'Meta CAPI network request failed.'};
  }
}
