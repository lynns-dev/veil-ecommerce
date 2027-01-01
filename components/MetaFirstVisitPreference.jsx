import React from 'react';
import Link from 'next/link';
import { firstVisitPreferenceRoute, showFirstVisitPreference, updateAdsPreference, META_PREF_EVENT } from '../lib/metaConsent';
import { metaPreferenceRequiresReload } from '../lib/fbPixel';

// Inline in the storefront, not an overlay. Checkout and payment-return
// pages are intentionally excluded; never replay a pre-choice PageView.
export default function MetaFirstVisitPreference({pathname}) {
  const [visible,setVisible]=React.useState(false),[busy,setBusy]=React.useState(false),[error,setError]=React.useState('');
  React.useEffect(()=>{
    setError("");
    const update=()=>setVisible(showFirstVisitPreference(pathname));
    update();
    window.addEventListener(META_PREF_EVENT,update);
    window.addEventListener('focus',update);
    return ()=>{window.removeEventListener(META_PREF_EVENT,update);window.removeEventListener('focus',update);};
  },[pathname]);
  const save=async allow=>{
    setBusy(true);setError('');
    try {
      const enabled=await updateAdsPreference(allow);
      if(allow&&!enabled&&!showFirstVisitPreference(pathname))setVisible(false);
      if(enabled&&metaPreferenceRequiresReload())setError('Reload the page to apply your preference.');
    }catch {
      setVisible(true);
      setError('Measurement is off. Your preference could not be saved; please retry.');
    }finally{setBusy(false);}
  };
  if(!firstVisitPreferenceRoute(pathname)||(!visible&&!error))return null;
  return <aside className="meta-choice" aria-label="Optional Meta advertising measurement">
    <div>Allow optional Meta advertising measurement, including hashed contact details you provide? <Link href="/privacy">Privacy &amp; preferences</Link>.</div>
    <div className="meta-actions"><button type="button" disabled={busy} onClick={()=>save(true)}>Allow</button><button type="button" disabled={busy} onClick={()=>save(false)}>Keep off</button></div>
    {error&&<span role="status">{error}</span>}
    <style jsx>{`
      .meta-choice {display:flex;gap:12px;align-items:center;justify-content:center;flex-wrap:wrap;padding:10px 16px;background:#faf7f2;color:#292929;font-size:12px;line-height:1.4;border-bottom:1px solid #ddd8cf;}
      .meta-choice :global(a) {color:inherit;text-decoration:underline;}
      .meta-actions {display:flex;gap:8px;}
      button {font:inherit;color:inherit;background:transparent;border:1px solid currentColor;border-radius:20px;min-height:36px;min-width:76px;padding:6px 12px;cursor:pointer;}
      button:disabled {opacity:.5;cursor:default;}
      span {flex-basis:100%;text-align:center;}
    `}</style>
  </aside>;
}
