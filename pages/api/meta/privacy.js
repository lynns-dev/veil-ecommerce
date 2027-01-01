import { META_GRANT } from '../../../lib/metaConsent';
import { newGrant, revokeGrant, preferenceCookies, privacySignal } from '../../../lib/metaConsentServer';
export default async function handler(req, res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST') return res.status(405).end();
  try {
    if (!req.headers.origin || new URL(req.headers.origin).host !== req.headers.host) return res.status(403).end();
    if (typeof req.body?.allow!=='boolean') return res.status(400).end();
    const allow = req.body.allow && !privacySignal(req);
    if (!allow) res.setHeader('Set-Cookie',preferenceCookies(false));
    await revokeGrant(req.cookies?.[META_GRANT]);
    if (allow) res.setHeader('Set-Cookie',preferenceCookies(true,await newGrant()));
    return res.status(200).json({ allow });
  } catch {
    // Even on failure, block local tracking but retain HttpOnly grant cookie
    // so the person may retry revocation of the same stored grant.
    res.setHeader('Set-Cookie','veil-meta-ad-pref=deny; Path=/; SameSite=Lax; Secure; Max-Age=604800');
    return res.status(503).json({error:'Advertising preference could not be saved.'});
  }
}
