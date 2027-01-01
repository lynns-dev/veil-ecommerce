import crypto from 'crypto';
import { requestGrant, activeGrant } from './metaConsentServer';
export async function verifiedReturnMatch(req, pending, email) {
  const grant=requestGrant(req);
  if(!grant || pending?.browser?.consentGrant!==grant || !pending.sessionId || req?.headers?.['x-veil-checkout-session']!==pending.sessionId) return null;
  const normalized=typeof email==='string'?email.trim().toLowerCase():'';
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || !(await activeGrant(grant))) return null;
  return {emailHash:crypto.createHash('sha256').update(normalized).digest('hex'),sessionId:pending.sessionId};
}
