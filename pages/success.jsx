import { ensureAdsPreference } from '../lib/metaConsent';
import React from 'react';
import Link from 'next/link';
import Header from '../components/Header';
import Marquee from '../components/Marquee';
import Footer from '../components/Footer';
import { useCart } from '../lib/useCart';
import { trackVerifiedPurchase } from '../lib/browserPurchase';
import { T, S } from '../lib/theme';
import { trackExpStep } from '../lib/experiments';

export default function SuccessPage() {
  const { clear } = useCart();

  React.useEffect(() => {
    // checkout.jsx only navigates here after a Bankful charge has already
    // been approved and fulfilled server-side, so a purchase record being
    // present is enough on its own — no processor-specific status to check.
    const raw = sessionStorage.getItem('veil-purchase');
    sessionStorage.removeItem('veil-purchase');
    if (!raw) return;
    clear();
    try {
      const purchase = JSON.parse(raw);
      trackExpStep('purchased', { subtotal: Number(purchase.amount) || 0 });
      ensureAdsPreference(true).then(allowed=>{if(allowed)trackVerifiedPurchase(purchase);}).catch(()=>{});
    } catch {
      // malformed sessionStorage value — nothing to track
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <Header cartCount={0} onCartClick={() => {}} />
      <section style={{ maxWidth: 640, margin: '0 auto', padding: '120px 40px', textAlign: 'center' }}>
        <p style={S.label}>Thank you</p>
        <h1 style={{ fontFamily: T.serif, fontWeight: 300, fontSize: 'clamp(38px,5vw,60px)', margin: '16px 0 20px' }}>Your ritual is <span style={S.it}>on its way.</span></h1>
        <p style={{ color: T.soft, fontSize: 16, marginBottom: 34 }}>We’ve received your order and sent a confirmation to your email.</p>
        <Link href="/" style={S.btnOutline}>Return home</Link>
      </section>
      <Marquee />
      <Footer />
    </div>
  );
}
