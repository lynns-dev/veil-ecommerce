import crypto from 'crypto';
import { META_PREF, META_GRANT } from './metaConsent';
export const GRANT_SECONDS = 7 * 24 * 60 * 60;
const valid = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
const key = id => 'veil:meta-consent:' + id;
export function privacySignal(req) {
  return String(req?.headers?.['sec-gpc'] || '') === '1' || String(req?.headers?.dnt || '') === '1';
}
export function requestGrant(req) {
  const c = req?.cookies || {};
  return !privacySignal(req) && c[META_PREF] === 'allow' && valid(c[META_GRANT]) ? c[META_GRANT] : null;
}
async function kv(command) {
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) throw new Error('Advertising preference unavailable');
  const r = await fetch(process.env.KV_REST_API_URL, { method:'POST', headers:{Authorization:'Bearer '+process.env.KV_REST_API_TOKEN,'Content-Type':'application/json'},body:JSON.stringify(command),signal:AbortSignal.timeout(2000) });
  const data = await r.json(); if(!r.ok || data.error) throw new Error('Advertising preference unavailable'); return data.result;
}
export async function activeGrant(id) {
  if (!valid(id)) return false;
  try { return await kv(['GET', key(id)]) === 'allow'; } catch { return false; }
}
export async function revokeGrant(id) {
  if (valid(id)) await kv(['DEL', key(id)]);
}
export async function newGrant() {
  const id = crypto.randomBytes(32).toString('hex');
  if (await kv(['SET', key(id), 'allow', 'EX', GRANT_SECONDS]) !== 'OK') throw new Error('Advertising preference unavailable');
  return id;
}
export function preferenceCookies(allow, grant) {
  const attrs = '; Path=/; SameSite=Lax; Secure; Max-Age=' + GRANT_SECONDS;
  return [META_PREF+'='+(allow?'allow':'deny')+attrs,META_GRANT+'='+(allow?grant:'')+'; HttpOnly; Path=/; SameSite=Lax; Secure; Max-Age='+(allow?GRANT_SECONDS:0)];
}
