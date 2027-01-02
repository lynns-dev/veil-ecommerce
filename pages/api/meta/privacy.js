import { META_PREF,META_GRANT } from '../../../lib/metaConsent';
import { newGrant,revokeGrant,preferenceCookies,privacySignal,productionMeasurement,eligibleRegion,grantPermission } from '../../../lib/metaConsentServer';
export default async function handler(req,res){
  res.setHeader('Cache-Control','no-store');
  if(req.method!=='POST')return res.status(405).end();
  if(!productionMeasurement())return res.status(200).json({allow:false,permission:'unknown'});
  try{
    if(!req.headers.origin||new URL(req.headers.origin).host!==req.headers.host||!['veilpuff.com','www.veilpuff.com'].includes(req.headers.host))return res.status(403).end();
    const automatic=['auto','existing'].includes(req.body?.mode);
    if(!automatic&&typeof req.body?.allow!=='boolean')return res.status(400).end();
    const c=req.cookies||{},id=c[META_GRANT];
    if(privacySignal(req)||req.body?.allow===false||(automatic&&c[META_PREF]==='deny')){res.setHeader('Set-Cookie',preferenceCookies('deny'));await revokeGrant(id);return res.status(200).json({allow:false,permission:'deny'});}
    const region=eligibleRegion(req),stored=automatic?await grantPermission(id):null;
    const basis=automatic?(c[META_PREF]==='allow'&&stored==='explicit'?'explicit':region?'regional:'+region:null):'explicit';
    if(!basis){await revokeGrant(id);res.setHeader('Set-Cookie',preferenceCookies('unknown'));return res.status(200).json({allow:false,permission:'unknown'});}
    const permission=basis==='explicit'?'allow':'regional';
    if(req.body?.mode==='existing'&&!(stored===basis&&c[META_PREF]===permission))return res.status(200).json({allow:false,permission:'unknown'});
    if(automatic&&stored===basis&&c[META_PREF]===permission)return res.status(200).json({allow:true,permission});
    await revokeGrant(id);res.setHeader('Set-Cookie',preferenceCookies(permission,await newGrant(basis)));return res.status(200).json({allow:true,permission});
  }catch{res.setHeader('Set-Cookie','veil-meta-ad-pref=deny; Path=/; SameSite=Lax; Secure; Max-Age=31536000');return res.status(503).json({error:'Advertising preference could not be saved.'});}
}
