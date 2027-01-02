import { ensureAdsPreference } from '../lib/metaConsent';
import MetaNotice from '../components/MetaNotice';
import { bogoDiscount, BOGO_ANNOUNCEMENT } from '../lib/promos';
import StripeCheckoutButton from '../components/StripeCheckoutButton';
const STRIPE_ONLY = process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_ENABLED === 'true';
import { activePromo } from '../lib/promos';
import { paymentFetch } from '../lib/paymentFetch';
import React from 'react';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import ProductVisual from '../components/ProductVisual';
import AddressFields from '../components/AddressFields';
import { useCart } from '../lib/useCart';
import {
  createSquareCard, tokenizeSquareCard,
  createApplePayButton, createGooglePayButton, tokenizeWallet,
} from '../lib/squareClient';
import { PRODUCTS, getProductById } from '../lib/products';
import { firstTimeThisSession } from '../lib/funnelTracking';
import { fbTrack, generateEventId, refreshPixelIdentity } from '../lib/fbPixel';
import { getIdentity, rememberIdentity } from '../lib/identity';
import { getStoredAttribution } from '../lib/attribution';
import { getSessionId } from '../lib/session';
import { T, S } from '../lib/theme';
import { renderAmazonPayButton } from '../lib/amazonPayClient';
import AfterpayButton from '../components/AfterpayButton';
import CashAppPayButton from '../components/CashAppPayButton';
import { shippingFor } from '../lib/shipping';

// Third and final step of the ad funnel — a single-page "order form" style
// checkout (product + quantity, shipping, payment all on one page), the
// structural pattern the funnel reference used. It reuses the exact same
// secure payment path as /checkout — Square's Web Payments SDK tokenizes
// the card client-side, then /api/square-checkout charges it server-side —
// a deliberate choice not to rebuild or duplicate that logic with a raw,
// untokenized card form. This page keeps its own local order state (one
// product + quantity) rather than depending on the shared cart, since it's
// meant to work as a standalone "buy this now" destination from an ad.
//
// Same honesty rule as /offer and /offer2: badges are pulled from real
// product data (lib/products.js), the guarantee is VEIL's real 30-day
// policy, and there's no fabricated accreditation badge, press logo, phone
// number, or countdown timer that doesn't correspond to something real.

const DEFAULT_DISCOUNT_CODE = 'VEIL15';

// Flat optional add-on for reshipment/refund if a package is lost, damaged,
// or stolen in transit — same offering and price as /checkout. Adjust
// freely; only means something to a shopper if there's a real support
// process behind it (reship/refund on request for orders that paid for it).
const SHIPPING_PROTECTION_PRICE = 2.79;

// Same bright, raised "3D" CTA as /offer and /offer2 — kept consistent
// across the funnel.
const ctaBtn = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
  background: 'linear-gradient(180deg, #FFD54A 0%, #FFB300 100%)',
  color: '#241900', border: 'none', borderRadius: 8, cursor: 'pointer',
  fontFamily: T.sans, fontWeight: 800, fontSize: 13, letterSpacing: '0.16em', textTransform: 'uppercase',
  boxShadow: '0 5px 0 #C98200, 0 10px 18px rgba(201,130,0,0.35)',
  transition: 'transform .08s ease, box-shadow .08s ease',
};
const SCENT_IDS = ['original', 'citron', 'violette', 'grand-jar'];

const EMPTY_ADDRESS = { name: '', address: '', apt: '', city: '', state: '', zip: '', phone: '' };

function LockIcon(props) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="5" y="11" width="14" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 11V7a4 4 0 1 1 8 0v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

// VEIL's shipping-protection mark — an open-flap box with a small
// shield-check badge overlapping its corner, reading as "this box is
// covered" rather than a generic insurance/shield glyph on its own.
function BoxProtectionIcon(props) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M2.5 7.5l7.5-3.7 7.5 3.7-7.5 3.7-7.5-3.7Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M2.5 7.5v7.6l7.5 3.7 7.5-3.7V7.5M10 11.2v7.6" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      <path d="M16.3 12.6l3 1v2.1c0 1.9-1.3 3-3 3.6-1.7-.6-3-1.7-3-3.6v-2.1l3-1Z" fill="#FCFBF7" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
      <path d="M15.2 16.3l.9.9 1.6-1.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function InfoIcon(props) {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.5" />
      <path d="M12 11v6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="12" cy="7.7" r="1" fill="currentColor" />
    </svg>
  );
}



export default function Offer3Page() {
  const router = useRouter();
  const { clear, applyDiscount, selectedDiscount: appliedDiscount, bogoActive } = useCart();

  const [selectedId, setSelectedId] = React.useState('original');
  const [quantity, setQuantity] = React.useState(1);
  const [email, setEmail] = React.useState('');
  const currentEmailRef=React.useRef(email);currentEmailRef.current=email;
  const capturedLeadRef=React.useRef(null);
  const [shipping, setShipping] = React.useState(EMPTY_ADDRESS);
  const [shippingProtection, setShippingProtection] = React.useState(false);

  // Payment — Square's Card element renders its own number/expiry/CVC/
  // postal-code fields into squareCardContainerRef; the returned Card
  // instance (not raw field values) lives in squareCardRef for tokenize()
  // at submit time. squareReady disables submit until it's actually mounted.
  const squareCardContainerRef = React.useRef(null);
  const squareCardRef = React.useRef(null);
  const [squareReady, setSquareReady] = React.useState(false);
  const [squareError, setSquareError] = React.useState('');

  // Apple Pay / Google Pay / Afterpay tokenize on click against the method
  // instance Square attaches into each container below.
  const appleMethodRef = React.useRef(null);
  const googleMethodRef = React.useRef(null);
  const [appleAvailable, setAppleAvailable] = React.useState(null);
  const [googleAvailable, setGoogleAvailable] = React.useState(null);

  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState('');
  const errorRef = React.useRef(null);
  const DISCOUNT_CODE = activePromo()?.code || DEFAULT_DISCOUNT_CODE;
  const [discountApplied, setDiscountApplied] = React.useState(false);

  // The error message renders once, near the "Place order" button at the
  // bottom of the form — fine for card errors (the shopper is already right
  // there), but Apple Pay/Google Pay/Afterpay live mid-page in the Payment
  // section. A validation failure from one of those buttons (e.g. missing
  // shipping address) used to set this same error with no visible reaction
  // near the button that was actually clicked. Scrolling it into view on
  // every change fixes that regardless of where on the page it originated.
  React.useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  const product = getProductById(selectedId);

  React.useEffect(() => {
    const { scent } = router.query;
    if (typeof scent === 'string' && PRODUCTS.some((p) => p.id === scent)) setSelectedId(scent);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.query.scent]);

  React.useEffect(() => {
    if (appliedDiscount?.code === DISCOUNT_CODE) {
      setDiscountApplied(true);
      return;
    }
    applyDiscount(DISCOUNT_CODE).then((r) => setDiscountApplied(!!r?.valid));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Mounts Square's own card-entry form into squareCardContainerRef once on
  // load — same pattern as /checkout. There's no raw number/expiry/CVC
  // state to manage here; Square's element owns those fields directly and
  // only ever hands back a token via tokenize().
  React.useEffect(() => {
    if (STRIPE_ONLY) return;
    let cancelled = false;
    (async () => {
      try {
        const card = await createSquareCard('square-card-container');
        if (cancelled) {
          await card.destroy();
          return;
        }
        squareCardRef.current = card;
        setSquareReady(true);
      } catch (err) {
        console.error('Square card setup failed:', err);
        setSquareError('Payment form failed to load — please refresh and try again.');
      }
    })();
    return () => {
      cancelled = true;
      if (squareCardRef.current) squareCardRef.current.destroy().catch(() => {});
    };
  }, []);

  // This page IS the checkout step of the funnel, so it fires the same
  // checkout_start tracking /checkout does. Waits for router.query so the
  // scent an ad link chose (?scent=…) is what gets reported rather than the
  // default, and fires each event at most once per scent per browser
  // session (lib/funnelTracking.js), so a refresh isn't another checkout.
  // Someone who picked their scent on /offer2 already sent AddToCart
  // there; anyone landing here directly sends it now, since choosing a
  // product on this order form is that same step.
  React.useEffect(() => {
    if (!router.isReady) return;
    const queryScent = typeof router.query.scent === 'string' && PRODUCTS.some((p) => p.id === router.query.scent)
      ? router.query.scent
      : null;
    const id = queryScent || selectedId;
    const item = getProductById(id);
    if (!item) return;
    const value = item.price * quantity;
    const track = (pixelEvent, funnelEvent, params) => {
      const eventId = generateEventId();
      fbTrack(pixelEvent, params, eventId);
      fetch('/api/track/event', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          event: funnelEvent,
          eventId,
          value,
          productName: item.name,
          contentId: id,
          contentIds: [id],
          contents: [{ id, quantity }],
          url: window.location.href,
          sessionId: getSessionId(),
          ...getIdentity(),
        }),
        keepalive: true,
      }).catch(() => {});
    };
    if (firstTimeThisSession(`addtocart:offer:${id}`)) {
      track('AddToCart', 'addtocart', { content_ids: [id], content_name: item.name, content_type: 'product', value, currency: 'USD' });
    }
    if (firstTimeThisSession(`checkout_start:offer:${id}`)) {
      track('InitiateCheckout', 'checkout_start', { content_ids: [id], value, currency: 'USD', num_items: quantity });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router.isReady]);

  const subtotal = product.price * quantity;
  const automaticBogo = bogoActive ? bogoDiscount([{ ...product, quantity }]) : null;
  const discountAmount = automaticBogo ? automaticBogo.value : discountApplied
    ? (appliedDiscount?.type === 'percent' ? Math.round(subtotal * ((appliedDiscount.value || 15) / 100) * 100) / 100 : Math.min(appliedDiscount?.value || 0, subtotal))
    : 0;
  const discountedSubtotal = subtotal - discountAmount;
  const addressEntered = Boolean(shipping.address.trim() && shipping.city.trim() && shipping.state && shipping.zip.trim());
  const shippingCost = !addressEntered ? 0 : shippingFor(subtotal);
  const shippingProtectionCost = shippingProtection ? SHIPPING_PROTECTION_PRICE : 0;
  const grandTotal = discountedSubtotal + shippingCost + shippingProtectionCost;

  // Apple Pay/Google Pay's button click handler is attached once (see the
  // wallet mount effect below) and can fire long after that — reading
  // email/shipping/product/quantity/grandTotal through this ref instead of
  // closing over them directly means it always sees what's currently on
  // the page, not what was there at mount.
  const latestRef = React.useRef({});
  latestRef.current = { email, shipping, product, quantity, grandTotal, shippingProtectionCost };

  // Amazon Pay (lib/amazonPayClient.js) — an alternative to the card form,
  // shown only once Amazon's button has rendered (hidden unless the
  // AMAZON_PAY_* env vars are set). Reads the order through latestRef at
  // click time, and checks email/address are filled in first since this
  // page collects them on the same screen.
  const [amazonPayReady, setAmazonPayReady] = React.useState(false);
  const [afterpayReady, setAfterpayReady] = React.useState(false);
  // Cash App Pay (components/CashAppPayButton.jsx): its checkout can only
  // be created once email and address are in, so the button appears then.
  const [cashAppReady, setCashAppReady] = React.useState(false);
  const cashAppEventId = React.useMemo(() => generateEventId(), []);
  const cashAppAddrOk = Boolean(shipping.address.trim() && shipping.city.trim() && shipping.state && shipping.zip.trim());
  React.useEffect(() => {
    if (STRIPE_ONLY) return;
    let cancelled = false;
    renderAmazonPayButton('amazon-pay-button', {
      getOrder: () => {
        const { email, shipping, product, quantity, grandTotal, shippingProtectionCost } = latestRef.current;
        const addrOk = Boolean(shipping.address.trim() && shipping.city.trim() && shipping.state && shipping.zip.trim());
        if (!email.trim() || !addrOk) return { error: 'Enter your email and shipping address before paying with Amazon Pay.' };
        rememberIdentity({ email, phone: shipping.phone });
        return {
          amount: grandTotal, items: [{ ...product, quantity }], email, shipping,
          eventId: generateEventId(), url: window.location.href,
          attribution: getStoredAttribution(), sessionId: getSessionId(),
          shippingProtection: shippingProtectionCost || 0, storeName: 'VEIL',
        };
      },
      onError: setError,
    }).then((ok) => { if (!cancelled) setAmazonPayReady(ok); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  // Mounts Apple Pay / Google Pay as soon as the Square SDK is ready — same
  // moment the card element becomes usable, not gated on shipping being
  // filled in, so a shopper who wants to pay with a wallet never has to
  // type an address first just to see the button (the section itself is
  // still positioned after Shipping Protection in the JSX below, so by the
  // time it's visible shipping is already filled in). Safe to mount this
  // early either way because handleWalletPay (below) still validates
  // email/shipping are filled in before it lets a click actually proceed to
  // tokenize() — the button existing isn't the same as the button working.
  // Each pre-declares a total when created (whatever grandTotal is at that
  // moment, which won't yet include shipping if the address isn't entered
  // yet); known limitation: that displayed total doesn't live-update as
  // scent/quantity/discount changes afterward (recreating the buttons on
  // every total change would flicker them) — the amount actually charged is
  // always read fresh from latestRef at tokenize time, so this is a display
  // lag, not a billing bug. (Afterpay is no longer one of Square's buttons
  // here: it has its own integration, components/AfterpayButton.jsx.)
  React.useEffect(() => {
    if (STRIPE_ONLY || !squareReady) return;
    let cancelled = false;
    const cleanupFns = [];

    (async () => {
      const amount = latestRef.current.grandTotal;

      const apple = await createApplePayButton(amount);
      if (!cancelled) {
        if (apple) {
          appleMethodRef.current = apple;
          setAppleAvailable(true);
        } else {
          setAppleAvailable(false);
        }
      }

      const google = await createGooglePayButton(amount, 'google-pay-button');
      if (cancelled) {
        google?.destroy?.().catch(() => {});
      } else if (google) {
        googleMethodRef.current = google;
        setGoogleAvailable(true);
        const btn = document.getElementById('google-pay-button');
        const onClick = (event) => { event.preventDefault(); handleWalletPay(googleMethodRef, 'Google Pay'); };
        btn?.addEventListener('click', onClick);
        cleanupFns.push(() => btn?.removeEventListener('click', onClick));
      } else {
        setGoogleAvailable(false);
      }

    })();

    return () => {
      cancelled = true;
      cleanupFns.forEach((fn) => fn());
      appleMethodRef.current?.destroy?.().catch(() => {});
      googleMethodRef.current?.destroy?.().catch(() => {});
      appleMethodRef.current = null;
      googleMethodRef.current = null;
      setAppleAvailable(false);
      setGoogleAvailable(false);
    };
    // handleWalletPay only ever reads fresh state via latestRef and stable
    // setters — safe to omit here so this doesn't re-attach on every
    // keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [squareReady]);

  // Same abandoned-checkout capture as /checkout — fires once the shopper
  // leaves the email field, so someone who lands here from an ad and
  // doesn't finish still ends up recorded somewhere, not lost entirely.
  // This page has no marketing opt-in control; record valid checkout
  // contact independently, never subscribe or enroll recovery implicitly.
  const handleEmailBlur = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
    // Same as /checkout: remember it for ad matching and re-init the Pixel
    // so the rest of this visit's events carry it (lib/identity.js).
    ensureAdsPreference().then(allowed=>{if(allowed&&currentEmailRef.current===email){rememberIdentity({email});refreshPixelIdentity(process.env.NEXT_PUBLIC_META_PIXEL_ID);}}).catch(()=>{});
    const cartSnapshot = [{ id: product.id, name: product.name, quantity, price: product.price, images: product.images }];
    const leadKey=email.trim().toLowerCase();
    if(capturedLeadRef.current===leadKey)return;
    capturedLeadRef.current=leadKey;
    fetch('/api/checkout-lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        cart: cartSnapshot,
        source: 'offer3',
        sessionId: getSessionId(),
        url: window.location.href,
      }),
      keepalive: true,
    }).then(r=>{if(!r.ok&&capturedLeadRef.current===leadKey)capturedLeadRef.current=null;}).catch(()=>{if(capturedLeadRef.current===leadKey)capturedLeadRef.current=null;});
  };

  // Shared by the card submit handler below and the Apple Pay/Google Pay
  // click handler — every Square payment method resolves to the same
  // single-use token shape, so charging and fulfilling it is identical
  // regardless of which method produced it. Reads email/shipping/product/
  // quantity/grandTotal from latestRef rather than closed-over state since
  // the wallet path can fire long after the render that created its
  // handler.
  const completeSquareOrder = async (token, paymentMethodLabel) => {
    const { email, shipping, product, quantity, grandTotal, shippingProtectionCost } = latestRef.current;
    const purchaseEventId = generateEventId();
    const items = [{ ...product, quantity }];
    // /success's browser Purchase reads the identity already provided by
    // the shopper, including a phone when a saved wallet supplies it.
    rememberIdentity({ email, phone: shipping.phone });

    const res = await paymentFetch('/api/square-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        amount: grandTotal,
        items,
        email,
        shipping,
        eventId: purchaseEventId,
        url: window.location.href,
        paymentMethod: paymentMethodLabel,
        attribution: getStoredAttribution(),
        shippingProtection: shippingProtectionCost || 0,
        sessionId: getSessionId(),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Payment failed');

    sessionStorage.setItem('veil-purchase', JSON.stringify({
      eventId: purchaseEventId,
      orderId: data.id,
      amount: grandTotal,
      contentIds: [product.id],
      contents: [{ id: product.id, quantity, item_price: product.price }],
    }));
    await router.push('/success');
    clear();
  };

  // Apple Pay / Google Pay only render their own button — there's no
  // "Complete Order" click to hang the usual form-level required-field
  // validation off of, so this checks email/shipping directly before
  // approving.
  const handleWalletPay = async (methodRef, label) => {
    setError('');
    const { email, shipping } = latestRef.current;
    const addrOk = Boolean(shipping.address.trim() && shipping.city.trim() && shipping.state && shipping.zip.trim());
    if (!email.trim() || !addrOk) {
      setError(`Enter your email and shipping address before paying with ${label}.`);
      return;
    }
    if (!methodRef.current) return;
    setSubmitting(true);
    try {
      const token = await tokenizeWallet(methodRef.current);
      await completeSquareOrder(token, `Square (${label})`);
    } catch (err) {
      if (!err.cancelled) {
        setError(err.message || 'Something went wrong. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };


  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email.trim()) {
      setError('Enter your email to place your order.');
      return;
    }
    handleEmailBlur();
    if (STRIPE_ONLY) return;
    if (!squareReady || !squareCardRef.current) {
      setError('Payment form is still loading — please wait a moment and try again.');
      return;
    }

    setSubmitting(true);
    try {
      // Step 1: tokenize the card via Square's Web Payments SDK
      // (lib/squareClient.js) — the raw card number never reaches our own
      // server, only Square's. The token is single-use.
      //
      // verificationDetails deliberately omitted entirely (not just
      // billingContact): passing ANY verificationDetails object still routes
      // tokenize() through Square's separate buyer-verification call to
      // pci-connect.squareup.com/v2/analytics/verifications, which — live,
      // confirmed via the real Square error response body — rejects this
      // account's location ("Invalid location id") even though that same
      // location processes real charges fine. The wallet buttons call
      // tokenize() with no arguments at all and always succeeded — mirroring
      // that here avoids the broken verification call.
      const token = await tokenizeSquareCard(squareCardRef.current);

      // Step 2: charge that token server-side (/api/square-checkout). Like
      // QuickBooks, a Square charge has no redirect step and no webhook — it
      // either succeeds or fails in this same request.
      await completeSquareOrder(token, 'Square');
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div>
      <Head>
        <title>VEIL — Complete Your Order</title>
      </Head>

      {bogoActive && (
        <div style={{ background: T.ink, color: T.white, textAlign: 'center', padding: '10px 16px', fontSize: 11, letterSpacing: '0.06em' }}>{BOGO_ANNOUNCEMENT}</div>
      )}
      {discountApplied && !automaticBogo && (
        <div style={{ background: T.ink, color: T.white, textAlign: 'center', padding: '10px 16px', fontSize: 11, letterSpacing: '0.14em', textTransform: 'uppercase' }}>
          Your {appliedDiscount?.value ?? 15}% discount has been applied &mdash; code {DISCOUNT_CODE}
        </div>
      )}

      <header style={topbar}>
        <Link href="/" style={{ ...S.wrap, display: 'flex', alignItems: 'center', justifyContent: 'center', height: 64, textDecoration: 'none' }}>
          <img src="/images/veil-logo-black.png" alt="VEIL" style={{ height: 24, width: 'auto' }} />
        </Link>
      </header>

      <div className="o3-progress" style={progressStrip}>
        <span style={progressStep}>1&nbsp; Your Order</span>
        <span style={progressArrow}>&rarr;</span>
        <span style={progressStep}>2&nbsp; Shipping</span>
        <span style={progressArrow}>&rarr;</span>
        <span style={progressStep}>3&nbsp; Payment</span>
      </div>

      <div className="o3-grid" style={checkoutGrid}>
        <form onSubmit={handleSubmit} style={formCol}>
          <section>
            <div style={sectionHead}>
              <h2 style={sectionTitle}>1. Choose Your Scent</h2>
            </div>
            <div className="o3-scent-grid" style={scentGrid}>
              {SCENT_IDS.map((id) => {
                const p = PRODUCTS.find((x) => x.id === id);
                if (!p) return null;
                const active = id === selectedId;
                const unitDiscounted = discountApplied && !automaticBogo ? Math.round(p.price * (1 - (appliedDiscount?.value ?? 15) / 100) * 100) / 100 : p.price;
                return (
                  <button
                    type="button"
                    key={id}
                    onClick={() => setSelectedId(id)}
                    style={{ ...scentTile, border: `1.5px solid ${active ? T.ink : T.line}`, outline: active ? `1px solid ${T.ink}` : 'none', outlineOffset: -2 }}
                  >
                    {p.badge && <span style={scentBadge}>{p.badge.toUpperCase()}</span>}
                    <div style={{ aspectRatio: '1/1', marginBottom: 10 }}>
                      <ProductVisual id={p.id} images={p.images} alt={p.name} width={140} />
                    </div>
                    <div style={{ fontFamily: T.serif, fontSize: 14, fontWeight: 400 }}>{p.name}</div>
                    <div style={{ marginTop: 6, display: 'flex', alignItems: 'baseline', gap: 8 }}>
                      {discountApplied && !automaticBogo && <span style={{ fontSize: 12, color: T.soft, textDecoration: 'line-through' }}>${p.price.toFixed(2)}</span>}
                      <span style={{ fontSize: 14, fontWeight: 700, color: T.ink }}>${unitDiscounted.toFixed(2)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginTop: 18 }}>
              <span style={{ fontSize: 13, color: T.soft }}>Quantity</span>
              <div style={qtyStepper}>
                <button type="button" onClick={() => setQuantity((q) => Math.max(1, q - 1))} style={qtyBtn} aria-label="Decrease quantity">&minus;</button>
                <span style={{ width: 28, textAlign: 'center', fontSize: 14 }}>{quantity}</span>
                <button type="button" onClick={() => setQuantity((q) => Math.min(9, q + 1))} style={qtyBtn} aria-label="Increase quantity">+</button>
              </div>
            </div>
          </section>

          <section style={{ marginTop: 32 }}>
            <div style={sectionHead}>
              <h2 style={sectionTitle}>2. Shipping</h2>
            </div>
            <input type="email" placeholder="Email" value={email} onChange={(e) => { setEmail(e.target.value); rememberIdentity({email:''}); }} onBlur={handleEmailBlur} style={{ ...input, marginBottom: 12 }} autoComplete="email" required />
                      <MetaNotice />
            <AddressFields value={shipping} onChange={setShipping} inputStyle={input} rowClass2="o3-row-2" />
          </section>

          <section style={{ marginTop: 16 }}>
            <div style={protectionCard}>
              <div style={protectionIconBox}>
                <BoxProtectionIcon style={{ color: T.ink }} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontFamily: T.sans, fontWeight: 700, fontSize: 14, color: T.ink }}>Shipping Protection</span>
                  <span title="Covers reshipment or a refund if your order is lost, damaged, or stolen in transit. Contact us and we'll make it right.">
                    <InfoIcon style={{ color: T.soft }} />
                  </span>
                </div>
                <div style={{ fontSize: 12, color: T.soft, marginTop: 2 }}>For lost, damaged, or stolen packages</div>
                <div style={{ fontSize: 13, color: T.ink, marginTop: 4 }}>${SHIPPING_PROTECTION_PRICE.toFixed(2)}</div>
              </div>
              <button
                type="button"
                onClick={() => setShippingProtection((v) => !v)}
                style={{ ...S.btnOutline, height: 38, padding: '0 20px', ...(shippingProtection ? { background: T.paper } : {}) }}
              >
                {shippingProtection ? 'Remove' : 'Add'}
              </button>
            </div>
          </section>

          <section style={{ marginTop: 32 }}>
            <h2 style={{ ...sectionTitle, marginBottom: 4 }}>3. Payment</h2>
            <p style={{ fontSize: 13, color: T.soft, marginBottom: 14 }}>All transactions are secure and encrypted.</p>

            {!STRIPE_ONLY && <>
            {/* Apple Pay / Google Pay, positioned after shipping is
                collected — both need email/shipping already filled in before
                handleWalletPay lets a click through to tokenize() (this
                doesn't collect shipping the way a native Apple Pay sheet
                can), so putting the buttons here instead of higher up means
                they're usable the moment they're visible instead of erroring
                on click. Google Pay's container always exists in the DOM
                (hidden via display:none, not conditional rendering) since
                Square's attach() needs to find it by id before we know
                whether that wallet is actually available on this browser/
                device; visible while still pending (available === null),
                not just once confirmed true, only collapsing once confirmed
                unavailable (=== false). Apple Pay has no attach()/container
                at all — it's our own native <button> below, styled with
                Safari's -apple-pay-button appearance, shown/hidden by the
                same tri-state rule via a plain conditional class instead.
                Sits above Amazon Pay / Afterpay / Cash App Pay, so shoppers
                see Apple/Google Pay first. */}
            <div style={{ display: (appleAvailable !== false || googleAvailable !== false) ? 'block' : 'none', marginBottom: 10 }}>
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ display: appleAvailable !== false ? 'block' : 'none' }}>
                  <button
                    type="button"
                    className="apple-pay-button"
                    aria-label="Apple Pay"
                    onClick={() => handleWalletPay(appleMethodRef, 'Apple Pay')}
                  />
                </div>
                <div style={{ display: googleAvailable !== false ? 'block' : 'none' }}>
                  <div id="google-pay-button" style={walletButtonContainer} />
                </div>
              </div>
            </div>

            {/* Amazon renders its own button here once configured; empty
                and spaceless until then. */}
            <div style={{ marginBottom: appleAvailable === true || googleAvailable === true || amazonPayReady || afterpayReady || cashAppReady ? 14 : 0 }}>
              <div id="amazon-pay-button" />
              {/* Afterpay (components/AfterpayButton.jsx) — shown only when
                  configured and the total is in Afterpay's range. */}
              <AfterpayButton
                total={grandTotal}
                onError={setError}
                onReady={setAfterpayReady}
                getOrder={() => {
                  const { email, shipping, product, quantity, grandTotal, shippingProtectionCost } = latestRef.current;
                  const addrOk = Boolean(shipping.address.trim() && shipping.city.trim() && shipping.state && shipping.zip.trim());
                  if (!email.trim() || !addrOk) return { error: 'Enter your email and shipping address before paying with Afterpay.' };
                  rememberIdentity({ email, phone: shipping.phone });
                  return {
                    amount: grandTotal, items: [{ ...product, quantity }], email, shipping,
                    eventId: generateEventId(), url: window.location.href,
                    attribution: getStoredAttribution(), sessionId: getSessionId(),
                    shippingProtection: shippingProtectionCost || 0,
                  };
                }}
              />
              <CashAppPayButton
                purchaseKey="veil-purchase"
                onError={setError}
                onReady={setCashAppReady}
                order={email.trim() && /@/.test(email) && cashAppAddrOk ? {
                  amount: grandTotal, items: [{ ...product, quantity }], email, shipping,
                  eventId: cashAppEventId, url: typeof window !== 'undefined' ? window.location.href : null,
                  attribution: getStoredAttribution(), sessionId: getSessionId(),
                  shippingProtection: shippingProtectionCost || 0,
                } : null}
              />
              {(appleAvailable === true || googleAvailable === true || amazonPayReady || afterpayReady || cashAppReady) && <p style={{ fontSize: 12, color: T.soft, textAlign: 'center', margin: '12px 0 0' }}>or pay by card</p>}
            </div>

            <div style={paymentList}>
              <div style={accordionRow}>
                <span style={{ fontWeight: 700, fontSize: 15 }}>Credit card</span>
              </div>
              <div style={accordionBody}>
                {/* Square's Web Payments SDK renders its own iframe-based
                    card number/expiry/CVC/postal fields into this container,
                    including its own network-brand logo as you type — see
                    the mount effect above. Nothing here reads or holds the
                    raw card data. */}
                <div id="square-card-container" style={squareCardContainer} />
                {!squareReady && !squareError && (
                  <p style={{ fontSize: 12, color: T.soft, marginTop: 8 }}>Loading payment form…</p>
                )}
                {squareError && (
                  <p style={{ fontSize: 12, color: '#a13d2b', marginTop: 8 }}>{squareError}</p>
                )}
              </div>
            </div>
            </>}
          </section>

          {error && <p ref={errorRef} style={errorText}>{error}</p>}

          {STRIPE_ONLY ? <StripeCheckoutButton onBusy={setSubmitting} disabled={submitting} onError={setError} getPayload={() => ({ items: [{ ...product, quantity }], email, shipping, amount: grandTotal, discountCode: automaticBogo?.code || (discountApplied ? appliedDiscount?.code : '') || '', freeShipping: shippingCost === 0, shippingProtection: shippingProtectionCost, eventId: generateEventId(), attribution: getStoredAttribution(), sessionId: getSessionId(), url: window.location.href })} /> : (          <button className="cta-3d" type="submit" disabled={submitting || !squareReady} style={{ ...ctaBtn, width: '100%', marginTop: 24, height: 58, opacity: submitting || !squareReady ? 0.6 : 1 }}>
            {submitting ? 'Processing…' : `Complete Order — $${grandTotal.toFixed(2)}`}
          </button>)}
          <div style={secureNote}>
            <LockIcon />
            <span>256-bit SSL encrypted &middot; your card details never touch our servers</span>
          </div>
          <p style={{ fontSize: 11, color: T.soft, textAlign: 'center', marginTop: 8 }}>Payments securely processed by {STRIPE_ONLY ? 'Stripe' : 'Square'}</p>
        </form>

        <aside style={summaryCol}>
          <div style={summaryItem}>
            <div style={summaryImgWrap}>
              <ProductVisual id={product.id} images={product.images} alt={product.name} width={48} hoverSwap={false} />
              <span style={qtyBadge}>{quantity}</span>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 14 }}>{product.name}</div>
              <div style={{ fontSize: 12, color: T.soft, marginTop: 2 }}>{product.size}</div>
            </div>
            <div style={{ fontSize: 14 }}>${subtotal.toFixed(2)}</div>
          </div>

          <div style={summaryRow}>
            <span style={{ color: T.soft }}>Subtotal</span>
            <span>${subtotal.toFixed(2)}</span>
          </div>
          {discountAmount > 0 && (
            <div style={summaryRow}>
              <span style={{ color: T.soft }}>{automaticBogo ? 'Buy One, Get One 50% Off — automatic' : `Promo (${DISCOUNT_CODE})`}</span>
              <span>&minus;${discountAmount.toFixed(2)}</span>
            </div>
          )}
          <div style={summaryRow}>
            <span style={{ color: T.soft }}>Shipping</span>
            <span>{!addressEntered ? 'Enter address' : (shippingCost === 0 ? 'Free' : `$${shippingCost.toFixed(2)}`)}</span>
          </div>
          {shippingProtection && (
            <div style={summaryRow}>
              <span style={{ color: T.soft }}>Shipping Protection</span>
              <span>${SHIPPING_PROTECTION_PRICE.toFixed(2)}</span>
            </div>
          )}
          <div style={{ ...summaryRow, borderTop: `1px solid ${T.line}`, paddingTop: 16, marginTop: 6 }}>
            <span style={{ fontFamily: T.sans, fontSize: 18 }}>Total</span>
            <span style={{ fontFamily: T.sans, fontSize: 24 }}>${grandTotal.toFixed(2)}</span>
          </div>

          <div style={{ marginTop: 24, padding: 18, border: `1px solid ${T.line}`, background: T.white }}>
            <div style={{ fontFamily: T.serif, fontSize: 15, marginBottom: 6 }}>30-Day Guarantee</div>
            <p style={{ fontSize: 12, color: T.soft, lineHeight: 1.6, margin: 0 }}>
              Not the right fit? Return it unopened within 30 days for a full refund to your original payment method.
            </p>
          </div>

          <div style={{ marginTop: 16, display: 'flex', flexWrap: 'wrap', gap: '6px 16px' }}>
            {['Talc-Free', 'Vegan & Cruelty-Free', 'Ships in 1 Business Day'].map((b) => (
              <span key={b} style={{ fontSize: 10, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.soft }}>{b}</span>
            ))}
          </div>
        </aside>
      </div>

      <div style={legalLinks}>
        <Link href="/terms">Terms &amp; Conditions</Link>
        <Link href="/privacy">Privacy Policy</Link>
        <Link href="/privacy#privacy-choices">Privacy Choices / Do Not Sell or Share</Link>
        <Link href="/returns">Return Policy</Link>
        <Link href="/shipping">Shipping Policy</Link>
      </div>

      <style jsx>{`
        .o3-row-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        .o3-row-3 { display: grid; grid-template-columns: 1.4fr 0.8fr 1fr; gap: 10px; }
        .o3-grid { grid-template-columns: 1.35fr 1fr; }
        .o3-scent-grid { grid-template-columns: repeat(4, 1fr); }
        .o3-progress { display: flex; }
        @media (max-width: 860px) {
          .o3-grid { grid-template-columns: 1fr; }
        }
        @media (max-width: 640px) {
          .o3-scent-grid { grid-template-columns: repeat(2, 1fr); }
          .o3-progress span:not(:first-child):not(:nth-child(2)) { display: none; }
        }
        @media (max-width: 520px) {
          .o3-row-3 { grid-template-columns: 1fr; }
        }
        :global(.cta-3d:hover:not(:disabled)) { filter: brightness(1.04); }
        :global(.cta-3d:active:not(:disabled)) {
          transform: translateY(4px);
          box-shadow: 0 1px 0 #C98200, 0 3px 8px rgba(201,130,0,0.3);
        }
        .apple-pay-button {
          display: inline-block;
          width: 100%;
          min-height: 44px;
          border-radius: 6px;
          -webkit-appearance: -apple-pay-button;
          -apple-pay-button-type: buy;
          -apple-pay-button-style: black;
        }
        @supports not (-webkit-appearance: -apple-pay-button) {
          .apple-pay-button { display: none; }
        }
      `}</style>
    </div>
  );
}

const topbar = { borderBottom: `1px solid ${T.line}`, textAlign: 'center' };
const progressStrip = { justifyContent: 'center', alignItems: 'center', gap: 14, padding: '14px 16px', background: T.paper, borderBottom: `1px solid ${T.line}`, fontSize: 12, letterSpacing: '0.08em', textTransform: 'uppercase', color: T.soft };
const progressStep = { color: T.ink };
const progressArrow = { color: T.soft };
const checkoutGrid = { display: 'grid', maxWidth: 1280, margin: '0 auto', columnGap: 40, rowGap: 20 };
const formCol = { padding: '32px 10px', borderRight: `1px solid ${T.line}` };
const summaryCol = { padding: '32px 40px', background: T.white };
const secureNote = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 10, fontSize: 12, color: T.soft };
const sectionHead = { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10, flexWrap: 'wrap', gap: 8 };
const sectionTitle = { fontFamily: T.sans, fontWeight: 700, fontSize: 20, margin: 0 };
// fontSize must stay at 16px or higher — below that, iOS Safari auto-zooms
// the whole page in when a shopper taps into any of these fields, which is
// the "moves the checkout page weird" behavior on focus.
const input = { width: '100%', height: 44, padding: '0 14px', border: `1px solid ${T.line}`, background: T.white, fontFamily: T.sans, fontSize: 16, fontWeight: 400, color: T.ink, outline: 'none', boxSizing: 'border-box', borderRadius: 4 };
const scentGrid = { display: 'grid', gap: 12 };
const scentTile = { position: 'relative', textAlign: 'left', cursor: 'pointer', background: T.white, padding: '14px 14px 16px', borderRadius: 4 };
const scentBadge = { position: 'absolute', top: 8, right: 8, fontSize: 9, letterSpacing: '0.08em', background: T.ink, color: T.white, padding: '3px 7px', borderRadius: 3 };
const qtyStepper = { display: 'flex', alignItems: 'center', gap: 0, border: `1px solid ${T.line}`, borderRadius: 4 };
const qtyBtn = { width: 32, height: 32, border: 'none', background: 'none', cursor: 'pointer', fontSize: 16, color: T.ink };
const paymentList = { border: `1.5px solid ${T.ink}`, borderRadius: 10, background: T.white, overflow: 'hidden' };
const accordionRow = { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 14px', borderBottom: `1px solid ${T.line}`, background: T.white };
const accordionBody = { padding: '14px 14px 18px', background: T.white };
// Square's Web Payments SDK renders its own iframe-based fields into this
// container (card.attach), already inside its own bordered/rounded box —
// no border/padding here, or the card ends up boxed twice; min-height only,
// to keep the layout from jumping while the SDK script loads and mounts.
const squareCardContainer = { minHeight: 48 };
const walletDivider = { fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.soft, textAlign: 'center', margin: 0 };
const orDivider = { display: 'flex', alignItems: 'center', gap: 12, margin: '20px 0 0' };
const orDividerLine = { flex: 1, height: 1, background: T.line };
const orDividerText = { fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.soft };
// No background/border here — Apple Pay and Google Pay each style their
// own attached button (their own colors, logo, corner radius).
const walletButtonContainer = { width: '100%', minHeight: 44 };
const protectionCard = {
  display: 'flex', alignItems: 'center', gap: 14, padding: 14,
  border: `1px solid ${T.line}`, borderRadius: 8, background: T.white,
};
const protectionIconBox = {
  width: 44, height: 44, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
  border: `1px solid ${T.line}`, borderRadius: 8, background: T.white,
};
const errorText = { color: '#a13d2b', fontSize: 13, marginTop: 20 };
const summaryItem = { display: 'flex', alignItems: 'center', gap: 14, padding: '0 0 16px' };
const summaryImgWrap = { position: 'relative', width: 48, height: 48, flexShrink: 0, overflow: 'hidden', border: `1px solid ${T.line}`, background: T.white };
const qtyBadge = { position: 'absolute', top: -8, right: -8, background: T.soft, color: T.white, borderRadius: '50%', width: 18, height: 18, fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center' };
const summaryRow = { display: 'flex', justifyContent: 'space-between', padding: '8px 0', fontSize: 14 };
const legalLinks = { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 20, maxWidth: 1280, margin: '0 auto', padding: '24px 40px 36px', fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.soft, borderTop: `1px solid ${T.line}` };
