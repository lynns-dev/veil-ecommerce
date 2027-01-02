import { ensureAdsPreference } from '../lib/metaConsent';
import MetaNotice from '../components/MetaNotice';
import OnePageCheckout from '../components/OnePageCheckout';
const STRIPE_ONLY = process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_ENABLED === 'true';
import StripeCheckoutButton from '../components/StripeCheckoutButton';
import DeferredStripePayment from '../components/DeferredStripePayment';
import ExpressStripeCheckout from '../components/ExpressStripeCheckout';
import CheckoutDiscount from '../components/CheckoutDiscount';
import CheckoutOrderRecap from '../components/CheckoutOrderRecap';
import { standardDeliveryEligible } from '../lib/standardDeliveryWindow';
import { paymentFetch } from '../lib/paymentFetch';
import ShopPayWallet from '../components/ShopPayWallet';
import React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/router';
import ProductVisual from '../components/ProductVisual';
import AddressFields from '../components/AddressFields';
import { useCart } from '../lib/useCart';
import {
  createSquareCard, tokenizeSquareCard,
  createApplePayButton, createGooglePayButton, tokenizeWallet,
} from '../lib/squareClient';
import { TASSEL_GIFT, getProductById } from '../lib/products';
import { computeCartTotals } from '../lib/cartTotals';
import { fbTrack, generateEventId, refreshPixelIdentity } from '../lib/fbPixel';
import { firstTimeThisSession, cartSignature } from '../lib/funnelTracking';
import { getStoredAttribution } from '../lib/attribution';
import { getSessionId } from '../lib/session';
import { getIdentity, rememberIdentity } from '../lib/identity';
import { setCheckoutStep } from '../lib/checkoutStage';
import { loadCheckoutProgress, saveCheckoutProgress, clearCheckoutProgress } from '../lib/checkoutProgress';
import { captureCheckoutEmail } from '../lib/emailPlatform';
import { T, S } from '../lib/theme';
import { trackExpStep } from '../lib/experiments';
import { renderAmazonPayButton } from '../lib/amazonPayClient';
import AfterpayButton from '../components/AfterpayButton';
import CashAppPayButton from '../components/CashAppPayButton';
import { shippingFor, FREE_SHIPPING_THRESHOLD } from '../lib/shipping';
import { stripeDeliveryReady, veilDeliveryEstimate } from '../lib/checkoutDelivery';

// Live checkout — charges through Square (Web Payments SDK), on a
// different Square account/location than any earlier live period this
// page has had — see .env.example for SQUARE_ACCESS_TOKEN/SQUARE_LOCATION_ID/
// NEXT_PUBLIC_SQUARE_APPLICATION_ID/NEXT_PUBLIC_SQUARE_LOCATION_ID. Identical
// twin kept at pages/checkout-square.jsx as the ready-to-restore Square copy
// (same reasoning as pages/checkout-qb.jsx for QuickBooks) — keep both
// non-payment sections and Square integration in sync by hand when any of
// the three checkout pages changes.
//
// A 2-step flow (Shipping -> Payment), modeled on Apple's own checkout
// (large touch-friendly fields/buttons) rather than the single long-scroll
// form this page used before — brand colors/fonts stay VEIL's own (black/
// white, Hanken Grotesk/Fraunces), not Apple's blue. Payment is the final
// step: its submit button ("Complete Order") tokenizes and charges the
// card directly rather than advancing to a separate review step. Each step
// is real, native <form> validation (required/type="email" on visible
// fields only — a step's inputs aren't in the DOM at all while another
// step is active, so the browser only ever validates what's currently on
// screen).
//
// Square's Web Payments SDK renders its own card number/expiry/CVC/postal
// element (a single bordered box, already merged the way this redesign
// wants a card field to look) into #square-card-container — see the mount
// effect below, gated on step === 2 since that container isn't in the DOM
// at all until Step 2 renders (Square's attach() needs the element to
// already exist). Apple Pay / Google Pay / Afterpay mount as soon as the
// card element is ready, each wrapped so a wallet that isn't available
// (unsupported browser/device, Afterpay's order-amount range, etc.) just
// doesn't show its button rather than breaking the rest of checkout.
//
// Billing address is always the shipping address entered in Step 1 — no
// separate billing-address toggle; Step 2 just displays it as a read-only
// recap.

const EMPTY_ADDRESS = { name: '', address: '', apt: '', city: '', state: '', zip: '', phone: '' };

// Social proof shown near the order summary — static copy, not pulled from
// lib/reviewsStore.js (those are per-product; these two are checkout-wide).
const FEATURED_REVIEWS = [
  {
    rating: 5,
    text: 'Feels like a little self care ritual every time I use it. Highly recommend if you like sophisticated, not-too-sweet scents.',
    author: 'Ashley R.',
  },
  {
    rating: 5,
    text: 'This smells like an expensive spa I once visited in Japan. I use it after the gym and it keeps me feeling fresh for hours.',
    author: 'Lauren N.',
  },
];

function LockIcon(props) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <rect x="5" y="11" width="14" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 11V7a4 4 0 1 1 8 0v4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

function ShipIcon(props) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M3 7l9-4 9 4-9 4-9-4Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M3 7v10l9 4 9-4V7M12 11v10" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  );
}

function ReturnIcon(props) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4 12a8 8 0 1 1 2.34 5.66" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M4 8v4h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function LeafIcon(props) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M5 19c9 0 14-5 14-14-9 0-14 5-14 14Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M5 19c0-6 3-9 9-11" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function CheckIcon(props) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true" {...props}>
      <path d="M4 12.5l5.5 5.5L20 6" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// Itemized cart (image/name/size/qty/price — the free Tassel gift, always
// present per below, shows "FREE" rather than "$0.00"), discount code
// entry, and the full price breakdown — shown once at the top of the form
// column on both steps (in the space the old Shipping/Payment step
// indicator used to occupy), so a shopper never loses sight of what
// they're buying while filling in the form beneath it.
function OrderItemsPanel({
  cart, subtotal, giftValue, hasGift, totalSavings, shippingCost, addressEntered, grandTotal, shippingEstimate,
  discountCode, setDiscountCode, discountMessage, setDiscountMessage, appliedDiscount, clearDiscount, handleApplyDiscount,
}) {
  return (
    <div style={reviewCard}>
      <div>
        {cart.map((item) => (
          <div key={item.id} style={{ ...summaryItem, gap: 12 }}>
            <div style={summaryImgWrap}>
              <ProductVisual id={item.id} images={item.images} alt={item.name} width={48} hoverSwap={false} />
              <span style={qtyBadge}>{item.quantity}</span>
            </div>
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 14 }}>{item.name}</div>
              <div style={{ fontSize: 12, color: T.soft, marginTop: 8 }}>{item.size}</div>
            </div>
            <div style={{ fontSize: 14, fontWeight: item.id === TASSEL_GIFT.id ? 700 : 400, color: item.id === TASSEL_GIFT.id ? T.green : T.ink }}>
              {item.id === TASSEL_GIFT.id ? 'FREE' : `$${(item.price * item.quantity).toFixed(2)}`}
            </div>
          </div>
        ))}
      </div>

      <CheckoutDiscount discountCode={discountCode} setDiscountCode={setDiscountCode} discountMessage={discountMessage} setDiscountMessage={setDiscountMessage} appliedDiscount={appliedDiscount} clearDiscount={clearDiscount} handleApplyDiscount={handleApplyDiscount} />

      <div style={{ marginTop: 16, paddingTop: 16, borderTop: `1px solid ${T.line}` }}>
        <div style={summaryRow}>
          <span style={{ color: T.soft }}>Subtotal</span>
          <span>${subtotal.toFixed(2)}</span>
        </div>
        {hasGift && (
          <div style={summaryRow}>
            <span style={{ color: T.soft }}>Gift</span>
            <span>
              <span style={{ textDecoration: 'line-through', color: T.soft, marginRight: 8 }}>${giftValue.toFixed(2)}</span>
              <span style={{ color: T.green, fontWeight: 700 }}>$0.00</span>
            </span>
          </div>
        )}
        {totalSavings > 0 && (
          <div style={summaryRow}>
            <span style={{ color: T.green }}>Savings</span>
            <span style={{ color: T.green, fontWeight: 700 }}>−${totalSavings.toFixed(2)}</span>
          </div>
        )}
        <div style={summaryRow}>
          <span style={{ color: T.soft }}>Shipping</span>
          <span>{!addressEntered ? 'Enter address' : (shippingCost === 0 ? 'Free' : `$${shippingCost.toFixed(2)}`)}</span>
        </div>
        {shippingEstimate && <p style={{ color: T.soft, fontSize: 12, margin: '0 0 8px' }}>{shippingEstimate}</p>}
        <div style={{ ...summaryRow, borderTop: `1px solid ${T.line}`, paddingTop: 12, marginTop: 8 }}>
          <span style={{ fontFamily: T.sans, fontSize: 18, lineHeight: '24px', fontWeight: 700 }}>Total</span>
          <span style={{ fontFamily: T.sans, fontSize: 20, fontWeight: 700 }}>${grandTotal.toFixed(2)}</span>
        </div>
      </div>
    </div>
  );
}

// Static list, both shown at once — this sits under the order summary
// sidebar, which is desktop-only (CSS hides the whole sidebar on mobile),
// so no separate visibility handling is needed here.
function FeaturedReviews({ reviews }) {
  return (
    <div style={featuredReviewsWrap}>
      <p style={fieldGroupLabel}>What customers are saying</p>
      {reviews.map((r) => (
        <div key={r.author} style={featuredReviewCard}>
          <div style={{ color: T.ink, fontSize: 13, letterSpacing: '0.05em' }}>
            {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}
          </div>
          <p style={{ fontSize: 13, color: T.ink, lineHeight: 1.6, margin: '8px 0 0' }}>&ldquo;{r.text}&rdquo;</p>
          <div style={{ fontSize: 12, color: T.soft, marginTop: 8 }}>{r.author}</div>
        </div>
      ))}
    </div>
  );
}

// Mobile-only (visibility handled by the .mobile-reviews-carousel CSS class
// on its wrapper) — cycles one review at a time rather than listing both,
// since there isn't room to show them side by side under a form button.
function ReviewsCarousel({ reviews }) {
  const [index, setIndex] = React.useState(0);
  React.useEffect(() => {
    if (reviews.length < 2) return;
    const id = setInterval(() => setIndex((i) => (i + 1) % reviews.length), 5000);
    return () => clearInterval(id);
  }, [reviews.length]);
  const r = reviews[index];
  return (
    <div>
      <p style={{ ...fieldGroupLabel, textAlign: 'center' }}>What customers are saying</p>
      <div style={featuredReviewCard}>
        <div style={{ color: T.ink, fontSize: 13, letterSpacing: '0.05em' }}>
          {'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}
        </div>
        <p style={{ fontSize: 13, color: T.ink, lineHeight: 1.6, margin: '8px 0 0' }}>&ldquo;{r.text}&rdquo;</p>
        <div style={{ fontSize: 12, color: T.soft, marginTop: 8 }}>{r.author}</div>
      </div>
      {reviews.length > 1 && (
        <div style={carouselDots}>
          {reviews.map((rev, i) => (
            <span key={rev.author} style={{ ...carouselDot, background: i === index ? T.ink : T.line }} />
          ))}
        </div>
      )}
    </div>
  );
}

export async function getServerSideProps() {
  return { props: {} };
}

export default function CheckoutPage() {
  const router = useRouter();
  const { cart, total, hydrated, clear, add, appliedDiscount, applyDiscount, clearDiscount: clearCartDiscount, codeDiscountAmount, discountedTotal } = useCart();
  // Split tests (lib/experiments.js): reached checkout with something in the bag.
  React.useEffect(() => { if (hydrated && cart.length > 0) trackExpStep('checkout_view'); }, [hydrated, cart.length > 0]);

  // Loaded once at mount — see lib/checkoutProgress.js. Seeds the step +
  // contact/shipping state below so a refresh mid-checkout resumes instead
  // of starting over.
  const [savedProgress] = React.useState(loadCheckoutProgress);

  // Contact + delivery
  const [email, setEmail] = React.useState(savedProgress?.email ?? '');
  const currentEmailRef=React.useRef(email);currentEmailRef.current=email;
  const capturedLeadRef=React.useRef(null);
  const [newsletter, setNewsletter] = React.useState(savedProgress?.newsletterOptIn === true);
  const [shipping, setShipping] = React.useState(savedProgress?.shipping ?? EMPTY_ADDRESS);
  const [sameBilling, setSameBilling] = React.useState(true);
  const [billing, setBilling] = React.useState(EMPTY_ADDRESS);

  // Payment — Square's Card element renders its own number/expiry/CVC/
  // postal-code fields into #square-card-container; the returned Card
  // instance lives in squareCardRef for tokenize() at submit time.
  // squareReady disables submit until it's actually mounted.
  const squareCardRef = React.useRef(null);
  const [squareReady, setSquareReady] = React.useState(false);
  const [squareError, setSquareError] = React.useState('');

  // Apple Pay / Google Pay / Afterpay tokenize on click against the method
  // instance Square attaches into each container below. Tri-state, not
  // boolean: null = still attaching (render the container visible, since
  // that's exactly when attach() needs it to have real dimensions —
  // Apple Pay's own button validates the target element's size at attach
  // time and silently fails against a zero-size/display:none container,
  // unlike Google Pay/Afterpay which tolerate it and just fill in once
  // visible). Only collapse a container once we know for sure (false).
  const appleMethodRef = React.useRef(null);
  const googleMethodRef = React.useRef(null);
  const [appleAvailable, setAppleAvailable] = React.useState(null);
  const [googleAvailable, setGoogleAvailable] = React.useState(null);
  // Temporary on-screen diagnostics for whichever wallet(s) fail to
  // initialize — remove once Apple Pay is confirmed working live; the
  // underlying error otherwise only ever reaches the browser console
  // (lib/squareClient.js's own console.error), which isn't reachable from
  // a phone without a separate computer.
  const [walletErrors, setWalletErrors] = React.useState({});

  // 2-step flow (Shipping -> Payment) — Step 1's submit and Step 2's Back
  // button are the only ways to move between them now that the step
  // indicator (which also let a shopper jump back by clicking a completed
  // step's label) is gone.
  const [step, setStep] = React.useState(() => (
    savedProgress?.step === 2 && (!STRIPE_ONLY || stripeDeliveryReady(savedProgress.email, savedProgress.shipping))
      ? 2 : 1
  ));

  // Reported to the live-view heartbeat in pages/_app.jsx (via
  // lib/checkoutStage.js) so admin can see which step visitors are stuck
  // on, not just that they're "at checkout" generically. Cleared on
  // unmount so a visitor who navigates away doesn't linger as mid-checkout
  // until their next heartbeat happens to overwrite it.
  React.useEffect(() => {
    setCheckoutStep(step);
    return () => setCheckoutStep(null);
  }, [step]);

  // Mirrors step/email/newsletter/shipping to sessionStorage on every
  // change so a mid-checkout refresh (F5, accidental reload) resumes on
  // the same step with the address/email already filled in, rather than
  // bouncing back to a blank Step 1. Cleared on successful order below.
  React.useEffect(() => {
    saveCheckoutProgress({ step, email, newsletterOptIn: newsletter, shipping });
  }, [step, email, newsletter, shipping]);

  // Historical funnel counter (admin's Today's funnel card) — reaching
  // Step 2 for the first time, deduped server-side per session so jumping
  // back and forth doesn't inflate this. Step 1 is already covered by the
  // existing checkout_start ping below.
  React.useEffect(() => {
    if (step !== 2) return;
    fetch('/api/track/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event: 'checkout_payment', sessionId: getSessionId() }),
      keepalive: true,
    }).catch(() => {});
  }, [step]);

  // Discount + UI state
  const [discountCode, setDiscountCode] = React.useState('');
  const [discountMessage, setDiscountMessage] = React.useState('');
  const [checkingDiscount, setCheckingDiscount] = React.useState(false);
  const discountRequest = React.useRef(false);
  const [receiptOpen, setReceiptOpen] = React.useState(false);
  const [expressTarget, setExpressTarget] = React.useState(null);
  // Go back to delivery validation before reinitializing Stripe after edits.
  const editDelivery = (setter, value) => {
    if (STRIPE_ONLY && step === 2) {
      setError('');
      setStep(1);
      setStripeReady(false);
    }
    setter(value);
  };
  const [submitting, setSubmitting] = React.useState(false);
  const [stripeReady, setStripeReady] = React.useState(false);
  const [paymentComplete, setPaymentComplete] = React.useState(false);
  const [stripeStartupError, setStripeStartupError] = React.useState(false);
  const [payHelp, setPayHelp] = React.useState(null);
  const validatePaymentRef = React.useRef(null);
  const stripeSubmitRef = React.useRef(null);
  const [error, setError] = React.useState('');
  const clearDiscount = React.useCallback(() => {
    clearCartDiscount();
    setError(current => /discount|promo.*code/i.test(current) ? '' : current);
  }, [clearCartDiscount]);
  React.useEffect(() => {
    if (/discount|promo.*code/i.test(error)) setDiscountMessage(error);
  }, [error]);
  const errorRef = React.useRef(null);

  // Scrolled into view on every change so an error is never left off-screen.
  React.useEffect(() => {
    if (error) errorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [error]);

  // Every step change scrolls back to the top of the form — otherwise
  // advancing from a long Step 1 (address fully filled in, scrolled down)
  // to a short Step 2 can leave the shopper staring at empty space below
  // the fold with no visible change.
  const formTopRef = React.useRef(null);
  const stripeStepHeadingRef = React.useRef(null);
  const firstRender = React.useRef(true);
  React.useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return; }
    if (STRIPE_ONLY) stripeStepHeadingRef.current?.focus({ preventScroll: true });
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [step]);

  React.useEffect(() => {
    if (appliedDiscount) setDiscountCode(appliedDiscount.fallback ? '' : appliedDiscount.code);
  }, [appliedDiscount]);

  React.useEffect(() => {
    if (hydrated && cart.length === 0) router.replace('/shop');
  }, [hydrated, cart.length, router]);

  React.useEffect(() => {
    if (!hydrated || cart.length === 0) return;
    // Once per distinct cart per browser session (lib/funnelTracking.js),
    // not on every load — the saved cart made each refresh or return visit
    // count as another checkout.
    if (!firstTimeThisSession(`checkout_start:cart:${cartSignature(cart)}`)) return;
    const eventId = generateEventId();
    fbTrack('InitiateCheckout', {
      content_ids: cart.map((i) => i.id),
      contents: cart.map((i) => ({ id: i.id, quantity: i.quantity })),
      value: total,
      currency: 'USD',
      num_items: cart.reduce((s, i) => s + i.quantity, 0),
    }, eventId);
    fetch('/api/track/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'checkout_start',
        eventId,
        value: total,
        contentIds: cart.map((i) => i.id),
        contents: cart.map((i) => ({ id: i.id, quantity: i.quantity })),
        url: window.location.href,
        sessionId: getSessionId(),
        ...getIdentity(),
      }),
      keepalive: true,
    }).catch(() => {});
    // Evaluated once per page load, not on every cart mutation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated]);

  // The Tassel is now a free gift on every order, not an opt-in upsell —
  // added automatically once the cart's hydrated rather than via a click,
  // and re-added if it's ever missing (cart.length as the dep, not the
  // tassel's own presence, so this can't loop: adding it changes length,
  // which re-runs the effect once more and then finds it already there).
  React.useEffect(() => {
    if (!hydrated || cart.length === 0) return;
    if (!cart.some((i) => i.id === TASSEL_GIFT.id)) {
      add({ ...TASSEL_GIFT, price: 0, originalPrice: TASSEL_GIFT.price }, 1, { silent: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, cart.length]);

  // Mounts Square's own card-entry form into #square-card-container —
  // gated on step === 2 since that container isn't in the DOM at all until
  // Step 2 renders (a step's inputs are removed entirely, not just hidden,
  // same as every other field on this page), and Square's attach() needs
  // the element to already exist. Re-mounts fresh every time Step 2 is
  // (re-)entered — going back to Step 1 unmounts the container along with
  // the rest of that step's JSX, which would otherwise leave the old Card
  // instance attached to a now-detached node.
  React.useEffect(() => {
    if (STRIPE_ONLY || step !== 2) return;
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
      if (squareCardRef.current) {
        squareCardRef.current.destroy().catch(() => {});
        squareCardRef.current = null;
      }
      setSquareReady(false);
    };
  }, [step]);

  const addressEntered = Boolean(shipping.address.trim() && shipping.city.trim() && shipping.state && shipping.zip.trim());
  const stripeAddressReady = stripeDeliveryReady(email, shipping);
  const separateBillingReady = stripeDeliveryReady(email, billing);

  // Mounts Apple Pay / Google Pay as soon as the Square SDK is ready (which
  // only happens on Step 2, per the effect above — shipping is always
  // already filled in by then, unlike this same code's previous single-page
  // layout). Each pre-declares a total when created (whatever grandTotal is
  // at that moment); known limitation: that displayed total doesn't
  // live-update as discounts change afterward (recreating the buttons on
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

      const apple = await createApplePayButton(amount, (err) => {
        const msg = err?.message || String(err);
        // Expected on every non-Safari browser (Square's own "unsupported"
        // error for that case) — the button is already hidden via
        // appleAvailable(false) below, so this isn't a real failure worth
        // surfacing as an error banner to the vast majority of shoppers.
        if (/apple pay is only available on safari/i.test(msg)) return;
        setWalletErrors((w) => ({ ...w, apple: msg }));
      });
      if (!cancelled) {
        if (apple) {
          appleMethodRef.current = apple;
          setAppleAvailable(true);
        } else {
          setAppleAvailable(false);
        }
      }

      const google = await createGooglePayButton(amount, 'google-pay-button', (err) => {
        setWalletErrors((w) => ({ ...w, google: err?.message || String(err) }));
      });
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
      // Reset to null (pending), not false — a re-mount (leaving and
      // re-entering Step 2) needs each container visible again for its
      // next attach() attempt, same reasoning as the initial state.
      setAppleAvailable(null);
      setGoogleAvailable(null);
      setWalletErrors({});
    };
    // handleWalletPay only ever reads fresh state via latestRef and stable
    // setters — safe to omit here so this doesn't re-attach on every
    // keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [squareReady]);

  const shippingCost = (!STRIPE_ONLY && !addressEntered) || cart.length === 0 ? 0 : shippingFor(total);
  // Subtotal covers the paid items only, with the free Tassel broken out
  // as its own $0.00 "Gift" row (its $15 value struck through). Its value
  // is deliberately NOT counted in "Savings" — see lib/cartTotals.js.
  const { subtotal, giftValue, totalSavings, hasGift, grandTotal } = computeCartTotals({
    cart, codeDiscountAmount, shippingCost, discountedTotal,
  });

  // Apple Pay/Google Pay's button click handler is attached once (see the
  // wallet mount effect above) and can fire long after that — reading
  // email/shipping/cart/grandTotal through this ref instead of closing
  // over them directly means it always sees what's currently on the page,
  // not what was there at mount.
  const latestRef = React.useRef({});
  latestRef.current = { email, shipping, cart, grandTotal };

  // Fires once the shopper's attention leaves the email field — a good
  // enough proxy for "entered their email" without hammering the KV store
  // on every keystroke. If they never complete the order, this is the only
  // record of them; lib/orderFulfillment.js upgrades the same entry to
  // 'purchased' if they do.
  const handleMarketingChange = e => {
    const checked=e.target.checked;setNewsletter(checked);
    if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) captureCheckoutEmail({email,consent:checked,withdrawCheckout:!checked,cartValue:total,items:cart});
  };
  const handleEmailBlur = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
    // Remember it for ad matching, and re-init the Pixel so the rest of
    // this visit's events carry it rather than waiting for the next page
    // load (lib/identity.js, lib/fbPixel.js).
    ensureAdsPreference().then(allowed=>{if(allowed&&currentEmailRef.current===email){rememberIdentity({email});refreshPixelIdentity(process.env.NEXT_PUBLIC_META_PIXEL_ID);}}).catch(()=>{});
    const leadKey=email.trim().toLowerCase();
    if(capturedLeadRef.current===leadKey)return;
    capturedLeadRef.current=leadKey;
    fetch('/api/checkout-lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email,
        cart: cart.map((i) => ({ id: i.id, name: i.name, quantity: i.quantity })),
        source: 'checkout',
        sessionId: getSessionId(),
        url: window.location.href,
      }),
      keepalive: true,
    }).then(r=>{if(!r.ok&&capturedLeadRef.current===leadKey)capturedLeadRef.current=null;}).catch(()=>{if(capturedLeadRef.current===leadKey)capturedLeadRef.current=null;});
    // Separately, import into the email platform's subscriber list —
    // Contact storage independent from optional unchecked marketing checkbox.
    captureCheckoutEmail({ email, consent: newsletter, cartValue: total, items: cart });
  };

  // Amazon Pay (lib/amazonPayClient.js) — an alternative to the card form
  // on Step 2, shown only once Amazon's button has actually rendered (it
  // stays hidden unless the AMAZON_PAY_* env vars are set). Same Meta
  // event-id handoff as the card path: the id generated here rides through
  // Amazon and back to /success's browser Purchase.
  const amazonOrderRef = React.useRef(null);
  amazonOrderRef.current = { email, shipping, cart, grandTotal };
  const [amazonPayReady, setAmazonPayReady] = React.useState(false);
  // Afterpay (components/AfterpayButton.jsx, lib/afterpay.js) — same idea,
  // shown only when configured and the total is in Afterpay's range.
  const [afterpayReady, setAfterpayReady] = React.useState(false);
  // Cash App Pay (components/CashAppPayButton.jsx), through the same
  // Afterpay account; its checkout is created once Step 2 is reached.
  const [cashAppReady, setCashAppReady] = React.useState(false);
  const cashAppEventId = React.useMemo(() => generateEventId(), []);
  React.useEffect(() => {
    if (STRIPE_ONLY || step !== 2) return undefined;
    let cancelled = false;
    renderAmazonPayButton('amazon-pay-button', {
      getOrder: () => {
        const { email, shipping, cart, grandTotal } = amazonOrderRef.current;
        rememberIdentity({ email, phone: shipping.phone });
        return {
          amount: grandTotal, items: cart, email, shipping,
          eventId: generateEventId(), url: window.location.href,
          attribution: getStoredAttribution(), sessionId: getSessionId(), storeName: 'VEIL',
        };
      },
      onError: setError,
    }).then((ok) => { if (!cancelled) setAmazonPayReady(ok); }).catch(() => {});
    return () => { cancelled = true; setAmazonPayReady(false); };
  }, [step]);

  const handleApplyDiscount = async (codeArg) => {
    const code = typeof codeArg === 'string' ? codeArg : discountCode;
    if (!code.trim() || submitting || discountRequest.current) return;
    discountRequest.current = true;
    setCheckingDiscount(true);
    setError(current => /discount|promo.*code/i.test(current) ? '' : current);
    setDiscountMessage('Checking…');
    let data;
    try {
      data = await applyDiscount(code, { checkout: STRIPE_ONLY });
    } finally {
      discountRequest.current = false;
      setCheckingDiscount(false);
    }
    if (data.blockedByBogo) {
      setDiscountMessage(data.message);
    } else if (data.retainedCode) {
      if (data.fallback) setDiscountCode('');
      setDiscountMessage(data.retainedEqual ? 'Your current discount already gives you these savings.'
        : data.retainedFallback ? 'Kept your checkout promotion because it saves you more.'
          : `Kept "${data.retainedCode}" because it saves you more.`);
    } else if (data.fallback) {
      setDiscountCode('');
      setDiscountMessage(`Checkout promotion applied: ${data.value}% off.`);
    } else if (data.valid) {
      setDiscountMessage(`Code "${data.code}" applied.`);
    } else if (data.error) {
      setDiscountMessage('Could not check that code — please try again.');
    } else {
      setDiscountMessage('That code isn’t valid.');
    }
    return data;
  };

  const goToStep = (n) => {
    setError('');
    setStep(n);
  };

  // Shared by the card submit handler below and the Apple Pay/Google Pay/
  // Afterpay click handlers — every Square payment method resolves to the
  // same single-use token shape, so charging and fulfilling it is
  // identical regardless of which method produced it. Reads email/
  // shipping/cart/grandTotal from latestRef rather than closed-over state
  // since the wallet path can fire long after the render that created its
  // handler.
  const completeSquareOrder = async (token, paymentMethodLabel) => {
    const { email, shipping, cart, grandTotal } = latestRef.current;
    const purchaseEventId = generateEventId();

    const res = await paymentFetch('/api/square-checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        amount: grandTotal,
        items: cart,
        email,
        shipping,
        eventId: purchaseEventId,
        url: window.location.href,
        paymentMethod: paymentMethodLabel,
        attribution: getStoredAttribution(),
        sessionId: getSessionId(),
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Payment failed');

    sessionStorage.setItem('veil-purchase', JSON.stringify({
      eventId: purchaseEventId,
      orderId: data.id,
      amount: grandTotal,
      contentIds: cart.map((i) => i.id),
      contents: cart.map((i) => ({ id: i.id, quantity: i.quantity, item_price: i.price })),
    }));
    clearCheckoutProgress();
    await router.push('/success');
    clear();
  };

  // Apple Pay / Google Pay / Afterpay only render their own button — there's
  // no "Complete Order" click to hang the usual form-level required-field
  // validation off of, so this checks email/shipping directly before
  // approving (belt-and-suspenders here since Step 2 can't be reached
  // without Step 1's own native validation having already passed).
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

  // Each step is real native <form> validation — required/type="email" on
  // whichever fields are actually mounted for the current step (a step
  // that isn't showing has its inputs removed from the DOM entirely, not
  // just hidden, so the browser only ever validates what's on screen).
  const handleStepSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (step === 1) {
      handleEmailBlur();
      // City/State are normally filled in from the ZIP rather than typed
      // (components/AddressFields.jsx), so native `required` can't vouch
      // for them — they aren't in the DOM while the lookup is holding
      // them. Guard here instead, otherwise a lookup still in flight lets
      // Step 1 pass with no city and the order is recorded with no
      // shippable address.
      if (!shipping.city.trim() || !shipping.state) {
        setError('Enter a ZIP code so we can confirm your city and state.');
        return;
      }
      goToStep(2);
      return;
    }

    // Step 2 — charge via Square's Card element.
    if (STRIPE_ONLY) { await stripeSubmitRef.current?.(); return; }
    if (!squareReady || !squareCardRef.current) {
      setError('Payment form is still loading — please wait a moment and try again.');
      return;
    }
    setSubmitting(true);
    try {
      // Step A: tokenize the card via Square's Web Payments SDK
      // (lib/squareClient.js) — the raw card number never reaches our own
      // server, only Square's. The token is single-use.
      //
      // verificationDetails deliberately omitted — passing one (even with
      // billingContact removed) routes tokenize() through Square's separate
      // buyer-verification call, which has previously rejected this
      // account's location even though the same location processes real
      // charges fine. The wallet buttons above call tokenize() with no
      // arguments and always succeed — mirroring that here avoids the
      // broken verification call.
      const token = await tokenizeSquareCard(squareCardRef.current);

      // Step B: charge that token server-side (/api/square-checkout) —
      // like every processor this site has used, a Square charge has no
      // redirect step and no webhook: it either succeeds or fails in this
      // same request, so fulfillment and the success-page navigation both
      // happen right here.
      await completeSquareOrder(token, 'Square');
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!hydrated || cart.length === 0) return null;

  if (STRIPE_ONLY) {
    const oneInput = { ...bigInput, height: 52, padding: '0 12px', border: '1px solid #aaa', borderRadius: 6, fontFamily: 'inherit' };
    const oneTitle = { margin: '0 0 12px', color: T.ink, fontFamily: 'inherit', fontSize: 18, fontWeight: 700, lineHeight: '24px' };
    const oneLabel = { fontSize: 14, margin: '0 0 8px', fontWeight: 600, color: T.ink };
    const section = { marginTop: 24 };
    const showPayment = step === 2;
    // The standard window applies to stocked catalog items in the contiguous U.S.
    // Unknown/stale SKUs, preorders and known unavailable products cannot advertise it.
    const datedEstimate = stripeAddressReady && standardDeliveryEligible(shipping.state) &&
      cart.every(item => {
        const product = item.id === TASSEL_GIFT.id ? TASSEL_GIFT : getProductById(item.id);
        return product && !product.preorder && !product.soldOut && product.inStock !== false;
      });
    const deliveryFallback = stripeAddressReady && shipping.state === 'PR' ? veilDeliveryEstimate(shipping.state) : '';
    const paymentBlock = checkingDiscount ? { target: 'pay', message: 'Checking your discount and order total. Give it a moment.' }
      : !stripeAddressReady ? { target: 'delivery', message: 'Complete your email and delivery address before paying.' }
      : !sameBilling && !separateBillingReady ? { target: 'billing', message: 'Complete the billing address or use your shipping address.' }
      : !stripeReady ? { target: 'payment', message: stripeStartupError ? 'Payment is temporarily unavailable. Your bag is saved.' : 'Secure payment is connecting. Give it a moment.' }
      : !paymentComplete ? { target: 'payment', message: 'Complete the payment details below to continue.' }
      : null;
    const paymentReady = !paymentBlock;
    const actionStyle = { ...bigButton, height: 54, borderRadius: 6, marginTop: 24 };
    // Warm the card form without exposing any hidden fields to keyboard or
    // screen-reader users. Keep both Stripe hosts mounted across step changes.
    const paymentVisibility = showPayment ? section : {
      position: 'absolute', top: 0, left: 0, right: 0, visibility: 'hidden', pointerEvents: 'none',
    };
    const errorNotice = error && <p role="alert" ref={errorRef} style={errorText}>{error}</p>;
    const submitDelivery = (event) => {
      event.preventDefault();
      if (submitting) return;
      handleEmailBlur();
      if (!stripeAddressReady) {
        setError('Enter your email and a complete U.S. or Puerto Rico delivery address. Check that the state and ZIP match.');
        return;
      }
      goToStep(2);
    };
    const submitPayment = async (event) => {
      event.preventDefault();
      if (submitting) return;
      const block = paymentBlock || (discountRequest.current ? { target: 'pay' } : !stripeSubmitRef.current ? { target: 'payment' } : null);
      if (block) {
        setPayHelp(block.target);
        const form = event.currentTarget;
        requestAnimationFrame(() => {
          const area = form?.querySelector(`[data-pay-section="${block.target}"]`);
          area?.scrollIntoView({ block: 'nearest' });
          const invalid = area?.querySelector('input:invalid, select:invalid');
          if (invalid) invalid.reportValidity();
          else if (block.target === 'payment' && stripeReady && !paymentComplete) void validatePaymentRef.current?.();
          else area?.querySelector('button:not(:disabled), input, select')?.focus({ preventScroll: true });
        });
        return;
      }
      setPayHelp(null);
      setError('');
      await stripeSubmitRef.current?.();
    };
    const helpAt = target => payHelp === target && paymentBlock?.target === target
      ? <p id="checkout-pay-help" role="alert" style={{ ...errorText, margin: '8px 0' }}>{paymentBlock.message}</p> : null;
    return (
      <OnePageCheckout total={grandTotal} summary={<OrderItemsPanel cart={cart} subtotal={subtotal} giftValue={giftValue} hasGift={hasGift}
        totalSavings={totalSavings} shippingCost={shippingCost} addressEntered grandTotal={grandTotal}
        shippingEstimate={showPayment ? '' : shipping.state === 'PR' && addressEntered ? veilDeliveryEstimate(shipping.state) : ''}
        discountCode={discountCode} setDiscountCode={setDiscountCode} discountMessage={discountMessage} setDiscountMessage={setDiscountMessage}
        appliedDiscount={appliedDiscount} clearDiscount={clearDiscount} handleApplyDiscount={handleApplyDiscount} />}>
        <div ref={formTopRef} />
        <form onSubmit={showPayment ? submitPayment : submitDelivery} style={{ position: 'relative' }}
          aria-label={showPayment ? 'Payment details' : 'Contact and delivery'}>
          <ExpressStripeCheckout amount={grandTotal} items={cart} discountCode={appliedDiscount?.code || ''}
            freeShipping={shippingCost === 0} disabled={submitting || checkingDiscount} onBusy={setSubmitting}
            getContext={() => ({ eventId: generateEventId(), url: window.location.href, attribution: getStoredAttribution(), sessionId: getSessionId() })} />
          <p aria-live="polite" style={{ color: T.soft, fontSize: 13, fontWeight: 600, margin: '0 0 12px' }}>
            {showPayment ? 'Step 2 of 2 · Payment' : 'Step 1 of 2 · Delivery'}
          </p>
          {!showPayment && <>
            <fieldset disabled={submitting} style={{ padding: 0, border: 0, margin: 0, minWidth: 0 }}>
              <section aria-labelledby="checkout-contact">
                <h1 id="checkout-contact" style={oneTitle} ref={stripeStepHeadingRef} tabIndex={-1}>Contact</h1>
                <input type="email" placeholder="Email" aria-label="Email" value={email} onChange={(e) => { setEmail(e.target.value); rememberIdentity({email:''}); }}
                  onBlur={handleEmailBlur} style={oneInput} autoComplete="email" required />
                      <MetaNotice />
                <label style={{ ...checkboxLabel, gap: 8 }}>
                  <input type="checkbox" checked={newsletter} onChange={handleMarketingChange} />
                  Email me with news and offers
                </label>
              </section>
              <section style={section} aria-labelledby="checkout-delivery">
                <h2 id="checkout-delivery" style={oneTitle}>Delivery</h2>
                <label htmlFor="checkout-country" style={{ display: 'block', ...oneLabel }}>Country/Region</label>
                <select id="checkout-country" defaultValue="United States" style={{ ...oneInput, marginBottom: 8 }}>
                  <option>United States</option>
                </select>
                <AddressFields value={shipping} onChange={setShipping} idPrefix="ship" inputStyle={oneInput} compact />
              </section>
            </fieldset>
            {errorNotice}
            <button type="submit" disabled={submitting} style={{ ...actionStyle, opacity: submitting ? 0.6 : 1 }}>Continue to payment</button>
          </>}
          {showPayment && <div data-pay-section="delivery" style={{ background: '#fafafa', border: '1px solid #ddd', borderRadius: 6, padding: 16, fontSize: 13 }}>
            <h2 ref={stripeStepHeadingRef} tabIndex={-1} style={oneTitle}>Delivering to</h2>
            {helpAt('delivery')}
            {shipping.name?.trim() && <div style={{ overflowWrap: 'anywhere' }}>{shipping.name.trim()}</div>}
            <div><strong>Contact:</strong> {email}</div>
            <div><strong>Deliver to:</strong> {shipping.address}{shipping.apt ? `, ${shipping.apt}` : ''}, {shipping.city}, {shipping.state} {shipping.zip}</div>
            <button type="button" disabled={submitting} onClick={() => goToStep(1)}
              style={{ border: 0, background: 'transparent', padding: '8px 0 0', cursor: 'pointer', textDecoration: 'underline' }}>
              Back to delivery
            </button>
          </div>}
          {showPayment && (
            <section style={section} aria-labelledby="checkout-billing" data-pay-section="billing">
              <fieldset disabled={submitting} style={{ padding: 0, border: 0, margin: 0, minWidth: 0 }}>
                <h2 id="checkout-billing" style={oneTitle}>Billing address</h2>
                {helpAt('billing')}
                <label style={{ ...checkboxLabel, gap: 8, marginTop: 0 }}>
                  <input type="checkbox" checked={sameBilling} onChange={(e) => setSameBilling(e.target.checked)} />
                  Use shipping address as billing address
                </label>
                {!sameBilling && <div style={{ marginTop: 12 }}>
                  <AddressFields value={billing} onChange={setBilling} idPrefix="bill" inputStyle={oneInput} compact />
                </div>}
              </fieldset>
            </section>
          )}
          <section style={paymentVisibility} aria-hidden={!showPayment} inert={showPayment ? undefined : ''} aria-labelledby="checkout-payment" data-pay-section="payment">
            <h2 id="checkout-payment" style={oneTitle}>Payment</h2>
            {helpAt('payment')}
            <p style={{ fontSize: 14, color: T.soft, margin: '0 0 12px' }}>All transactions are secure and encrypted.</p>
            <DeferredStripePayment validateRef={validatePaymentRef} onComplete={setPaymentComplete} onStartupError={setStripeStartupError}
              submitRef={stripeSubmitRef} onReady={setStripeReady} onBusy={setSubmitting} disabled={submitting || !showPayment} onError={setError}
              getBillingAddress={() => sameBilling ? shipping : separateBillingReady ? billing : null}
              getPayload={() => ({ items: cart, email: email.trim(), shipping, amount: grandTotal,
                discountCode: appliedDiscount?.code || '', freeShipping: shippingCost === 0, shippingProtection: 0,
                eventId: generateEventId(), attribution: getStoredAttribution(), sessionId: getSessionId(), url: window.location.href })} />
          </section>
          {showPayment && <>
            {errorNotice}
            <CheckoutOrderRecap items={cart} total={grandTotal} checkingDiscount={checkingDiscount}
              datedEstimate={datedEstimate} deliveryFallback={deliveryFallback} />
            <div data-pay-section="pay">
              {helpAt('pay')}
            <button type="submit" disabled={submitting} aria-disabled={!paymentReady || undefined}
              aria-describedby={payHelp && paymentBlock ? 'checkout-pay-help' : undefined}
              onClick={e => {
                if (paymentReady) return;
                e.preventDefault();
                void submitPayment({ preventDefault() {}, currentTarget: e.currentTarget.form });
              }}
              style={{ ...actionStyle, marginTop: 12, opacity: submitting || !paymentReady ? 0.6 : 1 }}>
              {submitting ? 'Processing…' : 'Place your order'}
            </button>
            </div>
          </>}
        </form>
      </OnePageCheckout>
    );
  }

  return (
    <div className={STRIPE_ONLY ? 'one-page-checkout' : undefined}>
      <header className="desktop-topbar" style={topbar}>
        <div style={{ ...S.wrap, display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 64 }}>
          <Link href="/" style={{ display: 'flex', alignItems: 'center', textDecoration: 'none' }}>
            <img src="/images/veil-logo-black.png" alt="VEIL" style={{ height: 24, width: 'auto' }} />
          </Link>
          <div style={secureBadge}>
            <LockIcon style={{ color: T.soft }} />
            <span>Secure Checkout</span>
          </div>
        </div>
      </header>

      {/* Mobile-only compact header — small lock badge + logo left, total
          right. White background (not the old T.paper toggle bar, which
          read as an off-white/gray band against the rest of the page).
          Tapping the total opens the itemized receipt popup below instead
          of the old inline-collapsing order summary, since that popup now
          covers the same job in less space. */}
      <header className="mobile-topbar" style={mobileTopbar}>
        <Link href="/" style={{ display: 'flex', alignItems: 'center', gap: 8, textDecoration: 'none' }}>
          <LockIcon style={{ color: T.soft, flexShrink: 0 }} />
          <img src="/images/veil-logo-black.png" alt="VEIL" style={{ height: 16, width: 'auto' }} />
        </Link>
        {!STRIPE_ONLY && <button type="button" onClick={() => setReceiptOpen(true)} style={mobileTotalButton}>
          <span style={{ fontFamily: T.sans, fontSize: 16, fontWeight: 700, textDecoration: 'underline', textUnderlineOffset: 3 }}>${grandTotal.toFixed(2)}</span>
          <span style={{ fontSize: 10, color: T.soft }}>▾</span>
        </button>}
      </header>

      {!STRIPE_ONLY && receiptOpen && (
        <div style={receiptOverlay} onClick={() => setReceiptOpen(false)}>
          <div style={receiptSheet} onClick={(e) => e.stopPropagation()}>
            <div style={receiptHead}>
              <span style={{ fontFamily: T.sans, fontWeight: 700, fontSize: 16 }}>Order summary</span>
              <button type="button" onClick={() => setReceiptOpen(false)} style={receiptClose} aria-label="Close">✕</button>
            </div>
            <div style={{ maxHeight: '40vh', overflowY: 'auto', padding: '4px 20px' }}>
              {cart.map((item) => (
                <div key={item.id} style={summaryItem}>
                  <div style={summaryImgWrap}>
                    <ProductVisual id={item.id} images={item.images} alt={item.name} width={48} hoverSwap={false} />
                    <span style={qtyBadge}>{item.quantity}</span>
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14 }}>{item.name}</div>
                    <div style={{ fontSize: 12, color: T.soft, marginTop: 2 }}>{item.size}</div>
                  </div>
                  <div style={{ fontSize: 14, fontWeight: item.id === TASSEL_GIFT.id ? 700 : 400, color: item.id === TASSEL_GIFT.id ? T.green : T.ink }}>
                    {item.id === TASSEL_GIFT.id ? 'FREE' : `$${(item.price * item.quantity).toFixed(2)}`}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ padding: '4px 20px 24px' }}>
              <div style={summaryRow}>
                <span style={{ color: T.soft }}>Subtotal</span>
                <span>${subtotal.toFixed(2)}</span>
              </div>
              {hasGift && (
                <div style={summaryRow}>
                  <span style={{ color: T.soft }}>Gift</span>
                  <span>
                    <span style={{ textDecoration: 'line-through', color: T.soft, marginRight: 8 }}>${giftValue.toFixed(2)}</span>
                    <span style={{ color: T.green, fontWeight: 700 }}>$0.00</span>
                  </span>
                </div>
              )}
              {totalSavings > 0 && (
                <div style={summaryRow}>
                  <span style={{ color: T.green }}>Savings</span>
                  <span style={{ color: T.green, fontWeight: 700 }}>−${totalSavings.toFixed(2)}</span>
                </div>
              )}
              <div style={summaryRow}>
                <span style={{ color: T.soft }}>Shipping</span>
                <span>{!addressEntered ? 'Enter address' : (shippingCost === 0 ? 'Free' : `$${shippingCost.toFixed(2)}`)}</span>
              </div>
              <div style={{ ...summaryRow, borderTop: `1px solid ${T.line}`, paddingTop: 16, marginTop: 6 }}>
                <span style={{ fontFamily: T.sans, fontSize: 18 }}>Total</span>
                <span style={{ fontFamily: T.sans, fontSize: 24 }}>${grandTotal.toFixed(2)}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="checkout-grid" style={checkoutGrid}>
        <div className="form-col" style={formCol}>
          <div ref={formTopRef} />
          {/* Desktop already has the same info in the sticky sidebar aside
              below — this inline panel is mobile-only there (that sidebar
              is hidden under 861px), so keeping it here too on desktop
              would just duplicate it above the shipping form. */}
          <div className="mobile-order-summary">
            <details open={STRIPE_ONLY ? undefined : true} className={STRIPE_ONLY ? 'summary-disclosure' : 'legacy-summary'}>
              {STRIPE_ONLY && <summary><span>Order summary</span><strong>${grandTotal.toFixed(2)}</strong></summary>}
            <OrderItemsPanel
              cart={cart}
              subtotal={subtotal}
              giftValue={giftValue}
              hasGift={hasGift}
              totalSavings={totalSavings}
              shippingCost={shippingCost}
              addressEntered={addressEntered}
              grandTotal={grandTotal}
              discountCode={discountCode}
              setDiscountCode={setDiscountCode}
              discountMessage={discountMessage}
              setDiscountMessage={setDiscountMessage}
              appliedDiscount={appliedDiscount}
              clearDiscount={clearDiscount}
              handleApplyDiscount={handleApplyDiscount}
            />
            </details>
          </div>

          {STRIPE_ONLY && <div ref={setExpressTarget} />}
          <form
            onSubmit={handleStepSubmit}
            // Defense in depth alongside the discount-code field's own
            // Enter handling above: on Step 2 specifically, Enter pressed
            // anywhere that isn't the actual "Complete Order" button must
            // never submit — that's a real charge, not a step advance like
            // Step 1. Step 1 keeps normal Enter-to-advance behavior; only
            // Step 2's real-money submit is guarded.
            onKeyDown={(e) => {
              if (step === 2 && e.key === 'Enter' && e.target.type !== 'submit') e.preventDefault();
            }}
          >
            {(STRIPE_ONLY || step === 1) && (
              <section className={STRIPE_ONLY ? 'delivery-section' : undefined} style={{ marginTop: STRIPE_ONLY ? 0 : 28 }}>
                {!STRIPE_ONLY && <h1 style={stepTitle}>Where should we send your order?</h1>}
                <fieldset disabled={STRIPE_ONLY && submitting} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
                  <div className="checkout-delivery-fields">
                    <div className="contact-block" style={{ marginTop: STRIPE_ONLY ? 0 : 26 }}>
                      {STRIPE_ONLY ? <h1 style={stepTitle}>Contact</h1> : <p style={fieldGroupLabel}>Contact</p>}
                      <input
                        type="email"
                        aria-label="Email"
                        placeholder="Email"
                        value={email}
                        onChange={(e) => editDelivery(setEmail, e.target.value)}
                        onBlur={handleEmailBlur}
                        style={STRIPE_ONLY ? stripeInput : bigInput}
                        autoComplete="email"
                        required
                      />
                      <MetaNotice />
                      <label style={checkboxLabel}>
                        <input type="checkbox" checked={newsletter} onChange={handleMarketingChange} />
                        Email me with news and offers
                      </label>
                    </div>
                    <div className="address-block" style={{ marginTop: STRIPE_ONLY ? 0 : 30 }}>
                      {STRIPE_ONLY ? <h2 style={stepTitle}>Delivery</h2> : <p style={fieldGroupLabel}>Shipping address</p>}
                      {STRIPE_ONLY && (
                        <div className="country-box">Country/region <span>United States</span></div>
                      )}
                      <AddressFields value={shipping} onChange={(address) => editDelivery(setShipping, address)} idPrefix="ship" inputStyle={STRIPE_ONLY ? stripeInput : bigInput} />
                      {shipping.state === 'PR' && <p style={{ color: T.soft, fontSize: 13, marginTop: 8 }}>Puerto Rico delivery may take 10 days or longer in transit.</p>}
                    </div>
                    {!STRIPE_ONLY && (
                      <div className="country-block" style={{ marginTop: 26 }}>
                        <p style={fieldGroupLabel}>Country</p>
                        <select value="United States" readOnly style={{ ...bigInput, color: T.soft }}>
                          <option>United States</option>
                        </select>
                      </div>
                    )}
                  </div>
                </fieldset>

                {!STRIPE_ONLY && step === 1 && (
                  <>
                    {error && <p ref={errorRef} style={errorText}>{error}</p>}
                    <button type="submit" style={{ ...bigButton, marginTop: 24 }}>Continue to final step</button>
                    <div className="mobile-reviews-carousel"><ReviewsCarousel reviews={FEATURED_REVIEWS} /></div>
                  </>
                )}
              </section>
            )}

            {STRIPE_ONLY && step === 1 && (
              <section className="payment-section" aria-labelledby="stripe-payment-title">
                <h2 id="stripe-payment-title" style={stepTitle}>Payment</h2>
                <p className="payment-helper">Confirm your contact and delivery details to load secure payment options.</p>
                {error && <p ref={errorRef} role="alert" style={errorText}>{error}</p>}
                <button type="submit" className="checkout-pay" style={bigButton}>Continue to payment</button>
              </section>
            )}
            {step === 2 && (
              <section className={STRIPE_ONLY ? 'payment-section' : undefined} style={STRIPE_ONLY ? undefined : { marginTop: 28 }}>
                {STRIPE_ONLY ? <h2 style={stepTitle}>Payment</h2> : <h1 style={stepTitle}>How do you want to pay?</h1>}
                <p style={{ fontSize: 13, color: T.soft, marginTop: 10 }}>All transactions are secure and encrypted.</p>

                {!STRIPE_ONLY && <>
                {/* Every way to pay other than typing a card, stacked above the
                    card form: Square's Apple Pay / Google Pay, then Amazon
                    Pay, Afterpay and Cash App Pay, with one "or pay by card"
                    line under whichever of them are showing.

                    Google Pay's container always exists in the DOM (hidden
                    via display:none, not conditional rendering) since
                    Square's attach() needs to find it by id before we know
                    whether that wallet is actually available on this
                    browser/device; visible while still pending
                    (available === null), not just once confirmed true,
                    only collapsing once confirmed unavailable (=== false).
                    Apple Pay has no attach()/container at all — it's our
                    own native <button>, styled with Safari's
                    -apple-pay-button appearance, shown/hidden by the same
                    tri-state rule. Amazon renders its own button into its
                    container once it's configured; until then it stays
                    empty and takes no space. */}
                <div style={{ marginTop: 20 }}>
                  <ShopPayWallet email={email} shippingCost={shippingCost} grandTotal={grandTotal}
                    purchaseKey="veil-purchase" onBusy={setSubmitting} onError={setError} />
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
                  <div id="amazon-pay-button" />
                  {step === 2 && (
                    <AfterpayButton
                      total={grandTotal}
                      onError={setError}
                      onReady={setAfterpayReady}
                      getOrder={() => {
                        const { email, shipping, cart, grandTotal } = amazonOrderRef.current;
                        rememberIdentity({ email, phone: shipping.phone });
                        return {
                          amount: grandTotal, items: cart, email, shipping,
                          eventId: generateEventId(), url: window.location.href,
                          attribution: getStoredAttribution(), sessionId: getSessionId(),
                        };
                      }}
                    />
                  )}
                  {step === 2 && (
                    <CashAppPayButton
                      purchaseKey="veil-purchase"
                      onError={setError}
                      onReady={setCashAppReady}
                      order={{
                        amount: grandTotal, items: cart, email, shipping,
                        eventId: cashAppEventId, url: typeof window !== 'undefined' ? window.location.href : null,
                        attribution: getStoredAttribution(), sessionId: getSessionId(),
                      }}
                    />
                  )}
                  {(appleAvailable === true || googleAvailable === true || amazonPayReady || afterpayReady || cashAppReady) && <p style={{ fontSize: 12, color: T.soft, textAlign: 'center', margin: '12px 0 0' }}>or pay by card</p>}
                </div>

                {/* Temporary — see the walletErrors state comment above.
                    Only renders when a wallet actually failed to
                    initialize, so it's silent once removed/unneeded. */}
                {Object.keys(walletErrors).length > 0 && (
                  <p style={{ fontSize: 11, color: '#a13d2b', marginTop: 10, lineHeight: 1.5 }}>
                    {Object.entries(walletErrors).map(([k, msg]) => `${k}: ${msg}`).join(' · ')}
                  </p>
                )}

                <div style={{ ...paymentList, marginTop: 20 }}>
                  <div style={accordionRow}>
                    <span style={{ fontWeight: 700, fontSize: 16 }}>Credit or Debit Card</span>
                  </div>
                  <div style={accordionBody}>
                    {/* Square's Web Payments SDK renders its own card
                        number/expiry/CVC/postal fields into this container,
                        including its own network-brand logo as you type —
                        see the mount effect above. Nothing here reads or
                        holds the raw card data. */}
                    <div id="square-card-container" style={squareCardContainer} />
                    {!squareReady && !squareError && (
                      <p style={{ fontSize: 12, color: T.soft, marginTop: 8 }}>Loading payment form…</p>
                    )}
                    {squareError && (
                      <p style={{ fontSize: 12, color: '#a13d2b', marginTop: 8 }}>{squareError}</p>
                    )}
                        <div className="card-reassurance">
                          <span className="accepted-card-logos" role="img" aria-label="Visa, Mastercard, American Express and Discover accepted">
                            {/* Official Square artwork; show its four major US card brands. */}
                            <img src="/images/square-accepted-cards.png" alt="" width="6033" height="462" />
                          </span>
                          <p><span aria-hidden="true">🔒</span> Secure checkout powered by Square.<br />Your card details are encrypted and never stored on our servers.</p>
                        </div>
                  </div>
                </div>

                </>}
                {(!STRIPE_ONLY || expressTarget) && <StripeCheckoutButton expressTarget={expressTarget} submitRef={stripeSubmitRef} onReady={setStripeReady} onBusy={setSubmitting} disabled={submitting} onError={setError} getPayload={() => ({ items: cart, email, shipping, amount: grandTotal, discountCode: appliedDiscount?.code || '', freeShipping: shippingCost === 0, shippingProtection: 0, eventId: generateEventId(), attribution: getStoredAttribution(), sessionId: getSessionId(), url: window.location.href })} />}

                <div style={{ marginTop: 20 }}>
                  <p style={fieldGroupLabel}>Billing address</p>
                  <div style={billingRecap}>
                    <CheckIcon style={{ color: T.ink, flexShrink: 0, marginTop: 3 }} />
                    <div>
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>Same as shipping address</div>
                      <div style={{ color: T.soft, fontSize: 13, lineHeight: 1.6 }}>
                        {shipping.name || `${shipping.firstName || ''} ${shipping.lastName || ''}`.trim()}<br />
                        {shipping.address}{shipping.apt ? `, ${shipping.apt}` : ''}<br />
                        {shipping.city}, {shipping.state} {shipping.zip}
                      </div>
                    </div>
                  </div>
                </div>

                {error && <p ref={errorRef} style={errorText}>{error}</p>}

                <div style={{ display: 'flex', gap: 12, marginTop: 24 }}>
                  {!STRIPE_ONLY && <button type="button" onClick={() => goToStep(1)} style={bigButtonSecondary} disabled={submitting}>
                    Back
                  </button>}
                  <button type="submit" className={STRIPE_ONLY ? 'checkout-pay' : undefined} disabled={submitting || !(STRIPE_ONLY ? stripeReady : squareReady)} style={{ ...bigButton, flex: 1, opacity: submitting || !(STRIPE_ONLY ? stripeReady : squareReady) ? 0.6 : 1 }}>
                    {submitting ? 'Processing…' : 'Place your order'}
                  </button>
                </div>

                <div className="mobile-reviews-carousel">
                  <ReviewsCarousel reviews={FEATURED_REVIEWS} />
                </div>

                <div style={secureNote}>
                  <LockIcon />
                  <span>256-bit SSL encrypted &middot; your card details never touch our servers</span>
                </div>
                <p style={{ fontSize: 11, color: T.soft, textAlign: 'center', marginTop: 8 }}>
                  Payments securely processed by {STRIPE_ONLY ? 'Stripe' : 'Square'}
                </p>
              </section>
            )}
          </form>
        </div>

        <aside className="order-summary" style={STRIPE_ONLY ? stripeSummaryCol : summaryCol}>
          {STRIPE_ONLY && <h2 style={stepTitle}>Order summary</h2>}
          <div style={{ maxHeight: 340, overflowY: 'auto', marginBottom: 20 }}>
            {cart.map((item) => (
              <div key={item.id} style={summaryItem}>
                <div style={summaryImgWrap}>
                  <ProductVisual id={item.id} images={item.images} alt={item.name} width={48} hoverSwap={false} />
                  <span style={qtyBadge}>{item.quantity}</span>
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14 }}>{item.name}</div>
                  <div style={{ fontSize: 12, color: T.soft, marginTop: 2 }}>{item.size}</div>
                </div>
                <div style={{ fontSize: 14, fontWeight: item.id === TASSEL_GIFT.id ? 700 : 400, color: item.id === TASSEL_GIFT.id ? T.green : T.ink }}>
                  {item.id === TASSEL_GIFT.id ? 'FREE' : `$${(item.price * item.quantity).toFixed(2)}`}
                </div>
              </div>
            ))}
          </div>

          <div style={{ marginBottom: 16 }}><CheckoutDiscount discountCode={discountCode} setDiscountCode={setDiscountCode} discountMessage={discountMessage} setDiscountMessage={setDiscountMessage} appliedDiscount={appliedDiscount} clearDiscount={clearDiscount} handleApplyDiscount={handleApplyDiscount} /></div>

          <div style={summaryRow}>
            <span style={{ color: T.soft }}>Subtotal</span>
            <span>${subtotal.toFixed(2)}</span>
          </div>
          {hasGift && (
            <div style={summaryRow}>
              <span style={{ color: T.soft }}>Gift</span>
              <span>
                <span style={{ textDecoration: 'line-through', color: T.soft, marginRight: 8 }}>${giftValue.toFixed(2)}</span>
                <span style={{ color: T.green, fontWeight: 700 }}>$0.00</span>
              </span>
            </div>
          )}
          {totalSavings > 0 && (
            <div style={summaryRow}>
              <span style={{ color: T.green }}>Savings</span>
              <span style={{ color: T.green, fontWeight: 700 }}>−${totalSavings.toFixed(2)}</span>
            </div>
          )}
          <div style={summaryRow}>
            <span style={{ color: T.soft }}>Shipping</span>
            <span>{!addressEntered ? 'Enter address' : (shippingCost === 0 ? 'Free' : `$${shippingCost.toFixed(2)}`)}</span>
          </div>
          <div style={{ ...summaryRow, borderTop: `1px solid ${T.line}`, paddingTop: 16, marginTop: 6 }}>
            <span style={{ fontFamily: T.sans, fontSize: 18 }}>Total</span>
            <span style={{ fontFamily: T.sans, fontSize: 24 }}>${grandTotal.toFixed(2)}</span>
          </div>

          <FeaturedReviews reviews={FEATURED_REVIEWS} />
        </aside>
      </div>

      <div style={reassuranceWrap}>
        <div className="reassurance-grid" style={reassuranceGrid}>
          {[
            [ShipIcon, `Free shipping over $${FREE_SHIPPING_THRESHOLD}`, 'Ships within 1 business day.'],
            [ReturnIcon, '30-day returns', 'Not the right fit? Send it back for a full refund.'],
            [LockIcon, 'Secure checkout', `Payments encrypted and processed by ${STRIPE_ONLY ? 'Stripe' : 'Square'}.`],
            [LeafIcon, 'Vegan & cruelty-free', 'Every formula, always.'],
          ].map(([Icon, title, copy]) => (
            <div key={title} style={reassuranceItem}>
              <Icon style={{ color: T.ink, flexShrink: 0 }} />
              <div>
                <div style={{ fontFamily: T.sans, fontSize: 13, fontWeight: 700, color: T.ink }}>{title}</div>
                <div style={{ fontSize: 12, color: T.soft, marginTop: 2 }}>{copy}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div style={legalLinks}>
        <Link href="/terms">Terms & Conditions</Link>
        <Link href="/privacy">Privacy Policy</Link>
        <Link href="/privacy#privacy-choices">Privacy Choices / Do Not Sell or Share</Link>
        <Link href="/returns">Return Policy</Link>
        <Link href="/shipping">Shipping Policy</Link>
      </div>

      <style jsx>{`
        :global(#square-card-container .sq-card-message:empty) { display: none; }
        .card-reassurance { display: flex; flex-wrap: wrap; align-items: center; gap: 12px 20px; padding-top: 14px; }
        .accepted-card-logos { display: block; flex: 0 0 180px; width: 180px; height: 24px; overflow: hidden; }
        .accepted-card-logos img { display: block; width: auto; max-width: none; height: 24px; }
        .card-reassurance p { margin: 0; font-size: 11px; line-height: 1.5; color: #605750; }
        :global(.row-2) { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
        :global(.row-3) { display: grid; grid-template-columns: 1.4fr 0.8fr 1fr; gap: 10px; }
        .mobile-topbar { display: none; }
        .checkout-grid { grid-template-columns: 1.35fr 1fr; }
        .form-col { padding: 32px 20px; }
        .reassurance-grid { grid-template-columns: repeat(4, 1fr); }
        @media (max-width: 860px) {
          .reassurance-grid { grid-template-columns: repeat(2, 1fr); }
        }
        @media (max-width: 480px) {
          .reassurance-grid { grid-template-columns: 1fr; }
        }
        .checkout-delivery-fields { display: flex; flex-direction: column; }
        .country-block { order: 1; }
        .one-page-checkout .checkout-grid { grid-template-columns: minmax(0, 1.12fr) minmax(0, 1fr); gap: 0 !important; max-width: 1120px !important; }
        .one-page-checkout .form-col { min-width: 0; padding: 36px 38px; }
        .one-page-checkout .checkout-delivery-fields { gap: 28px; }
        .one-page-checkout .contact-block > input { margin-top: 12px; }
        .checkout-delivery-fields .address-block { order: -1; }
        .one-page-checkout .address-block { order: 0; }
        .one-page-checkout .country-box { display: block; margin: 12px 0; padding: 8px 12px; color: #605750; border: 1px solid #b8b8b8; border-radius: 8px; font-size: 12px; }
        .one-page-checkout .country-box span { display: block; color: #171512; font-size: 15px; margin-top: 2px; }
        .one-page-checkout .payment-section { margin-top: 28px; }
        .one-page-checkout .payment-helper { color: #605750; font-size: 14px; }
        .one-page-checkout .checkout-pay { border-radius: 8px !important; height: 54px !important; margin-top: 4px; }
        .legacy-summary > summary { display: none; }
        .summary-disclosure > summary { display: flex; justify-content: space-between; align-items: center; min-height: 52px; gap: 12px; cursor: pointer; font-size: 14px; list-style: none; }
        .summary-disclosure > summary::-webkit-details-marker { display: none; }
        .summary-disclosure > summary > span::after { content: " ▾"; }
        .summary-disclosure[open] > summary > span::after { content: " ▴"; }
        .order-summary { display: block; }
        @media (min-width: 861px) {
          .order-summary {
            position: sticky;
            top: 24px;
            align-self: start;
            max-height: calc(100vh - 48px);
            overflow-y: auto;
          }
        }
        .mobile-order-summary { display: block; }
        .mobile-reviews-carousel { display: none; }
        @media (max-width: 860px) {
          .checkout-grid { grid-template-columns: 1fr; }
          .desktop-topbar { display: none; }
          .mobile-topbar { display: flex; }
          .one-page-checkout .checkout-grid { grid-template-columns: minmax(0,1fr); }
          .one-page-checkout .form-col { padding: 0 20px 28px; border-right: 0 !important; }
          .one-page-checkout .mobile-order-summary { margin: 0 -20px 24px; padding: 0 20px; background: #f8f7f5; border-bottom: 1px solid #e3dfd9; }
          .summary-disclosure[open] { padding-bottom: 16px; }
          .order-summary { display: none; }
          .form-col { padding: 32px 25px; }
          .mobile-reviews-carousel { display: block; margin-top: 20px; }
        }
        @media (min-width: 861px) {
          .mobile-order-summary { display: none; }
        }
        @media (max-width: 520px) {
          :global(.row-3) { grid-template-columns: 1fr; }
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
// Compact mobile-only header — small logo left, total right (tap to open
// the itemized receipt popup). White background explicitly, not T.paper —
// the old T.paper toggle bar this replaces was reading as an off-white/
// gray band against the rest of the page on mobile.
// display is deliberately NOT set here — inline styles always beat CSS
// rules, so if 'none' were set inline here, the <style jsx> media query
// below meant to show this at mobile widths could never override it.
// display: none/flex lives entirely in that stylesheet instead.
const mobileTopbar = {
  alignItems: 'center', justifyContent: 'space-between',
  padding: '14px 20px', borderBottom: `1px solid ${T.line}`, background: T.white,
};
const mobileTotalButton = {
  display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: 'none',
  padding: 0, cursor: 'pointer', color: T.ink,
};
const receiptOverlay = {
  position: 'fixed', inset: 0, background: 'rgba(22,20,15,0.4)', zIndex: 50,
  display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
};
const receiptSheet = {
  width: '100%', maxWidth: 480, background: T.white, borderRadius: '20px 20px 0 0',
  maxHeight: '80vh', display: 'flex', flexDirection: 'column', overflow: 'hidden',
};
const receiptHead = {
  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
  padding: '18px 20px', borderBottom: `1px solid ${T.line}`,
};
const receiptClose = {
  background: 'none', border: 'none', cursor: 'pointer', fontSize: 16, color: T.soft, padding: 4,
};
const checkoutGrid = { display: 'grid', maxWidth: 1280, margin: '0 auto', columnGap: 40, rowGap: 20 };
// Horizontal padding lives in the .form-col CSS class below (not inline)
// specifically so the mobile media query can override it — an inline style
// always wins over a plain CSS rule regardless of media query, so this
// value can't just be bumped in place for mobile the way most of this
// file's styling works.
const formCol = { borderRight: `1px solid ${T.line}` };
const summaryCol = { padding: '32px 40px', background: T.white };
const secureNote = { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 14, fontSize: 12, color: T.soft };
const secureBadge = { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: T.soft, fontFamily: T.sans };

// Step heading — replaces the old small-caps section titles for the
// 2-step flow's single big question per screen. Sized down from an
// earlier 28px/800 — that read as too heavy/loud as the very first thing
// on the page, competing with the logo above it instead of sitting
// underneath it in the hierarchy.
const stepTitle = { fontFamily: T.sans, fontWeight: 700, fontSize: 22, margin: 0, color: T.ink, lineHeight: 1.25 };
// letterSpacing dropped from 0.12em to 0.04em — 0.12em on 11px uppercase
// text read as too spread out, especially on narrow mobile widths.
const fieldGroupLabel = {
  fontSize: 11, letterSpacing: '0.04em', textTransform: 'uppercase', color: T.soft, fontWeight: 700, marginBottom: 10,
};

// Bigger than the old `input` (58px vs 44px tall, 14px radius vs 4px) —
// "large buttons and forms, easy to press on phone" per request. fontSize
// stays 16px or higher — below that, iOS Safari auto-zooms the whole page
// in when a shopper taps into any of these fields.
const bigInput = {
  width: '100%', height: 58, padding: '0 18px', border: `1px solid ${T.fieldLine}`, background: T.white,
  fontFamily: T.sans, fontSize: 16, fontWeight: 400, color: T.ink, outline: 'none', boxSizing: 'border-box', borderRadius: 14,
};
const stripeInput = { ...bigInput, height: 50, borderRadius: 8, padding: '0 12px' };
const stripeSummaryCol = { ...summaryCol, background: '#f8f7f5', minWidth: 0 };
const bigButton = {
  ...S.btnFill, width: '100%', height: 60, borderRadius: 14, justifyContent: 'center',
  fontSize: 15, letterSpacing: 'normal', textTransform: 'none', fontWeight: 700,
};
const bigButtonSecondary = {
  ...S.btnOutline, height: 60, borderRadius: 14, justifyContent: 'center', padding: '0 26px',
  fontSize: 15, letterSpacing: 'normal', textTransform: 'none', fontWeight: 700,
};
// Same rounded/white-outline treatment as bigButtonSecondary, but sized to
// match bigInput's height (58px) exactly for the Apply button that sits
// directly beside a bigInput.
const smallOutlineButton = {
  ...S.btnOutline, height: 58, borderRadius: 14, justifyContent: 'center', padding: '0 22px',
  fontSize: 13, letterSpacing: 'normal', textTransform: 'none', fontWeight: 700,
};
const checkboxLabel = { display: 'flex', alignItems: 'center', gap: 10, marginTop: 12, fontSize: 13, color: T.soft };
const paymentList = { border: `1.5px solid ${T.ink}`, borderRadius: 14, background: T.white, overflow: 'hidden' };
const accordionRow = {
  display: 'flex', justifyContent: 'space-between', alignItems: 'center',
  padding: '18px 18px', borderBottom: `1px solid ${T.line}`, background: T.white,
};
const accordionBody = { padding: '16px 18px', background: T.white };
// Square's Web Payments SDK renders its own iframe-based fields into this
// container (card.attach), already inside its own bordered/rounded box —
// no border/padding here, or the card ends up boxed twice; min-height only,
// to keep the layout from jumping while the SDK script loads and mounts.
const squareCardContainer = { minHeight: 48 };
// No background/border/border-radius/overflow here — Apple Pay, Google
// Pay, and Afterpay each render their own styled button (their own colors,
// logo, corner radius, and — for Google Pay/Afterpay — an iframe sized to
// its own intrinsic dimensions). An earlier version added borderRadius +
// overflow:hidden to visually match this page's other rounded boxes, but
// that clipped the actual attached button (cut off, and reading as "too
// wide" since the clipped box no longer matched what Square rendered) —
// width: '100%' is the only sizing this container should constrain.
const walletButtonContainer = { width: '100%', minHeight: 44 };
const orDivider = { display: 'flex', alignItems: 'center', gap: 12, margin: '14px 0 0' };
const orDividerLine = { flex: 1, height: 1, background: T.line };
const orDividerText = { fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.soft };
const billingRecap = {
  display: 'flex', gap: 12, padding: 16, border: `1.5px solid ${T.line}`, borderRadius: 14, background: T.white, fontSize: 14,
};
const reviewCard = { padding: 16, border: `1.5px solid ${T.line}`, borderRadius: 14, background: T.white, fontSize: 14 };
const featuredReviewsWrap = { marginTop: 28, paddingTop: 24, borderTop: `1px solid ${T.line}` };
const featuredReviewCard = { padding: 16, border: `1.5px solid ${T.line}`, borderRadius: 14, background: T.paper, marginTop: 12 };
const carouselDots = { display: 'flex', justifyContent: 'center', gap: 6, marginTop: 10 };
const carouselDot = { width: 6, height: 6, borderRadius: '50%' };
const errorText = { color: '#a13d2b', fontSize: 13, marginTop: 16 };
const summaryItem = { display: 'flex', alignItems: 'center', gap: 14, padding: '12px 0' };
const summaryImgWrap = { position: 'relative', width: 48, height: 48, flexShrink: 0, overflow: 'hidden', border: `1px solid ${T.line}`, background: T.white };
const qtyBadge = {
  position: 'absolute', top: -8, right: -8, background: T.soft, color: T.white, borderRadius: '50%',
  width: 18, height: 18, fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center',
};
const summaryRow = { display: 'flex', justifyContent: 'space-between', padding: '8px 0', fontSize: 14 };
const reassuranceWrap = { borderTop: `1px solid ${T.line}`, background: T.paper };
const reassuranceGrid = { maxWidth: 1280, margin: '0 auto', padding: '32px 40px', display: 'grid', gap: 24 };
const reassuranceItem = { display: 'flex', alignItems: 'flex-start', gap: 12 };
const legalLinks = {
  display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 20,
  maxWidth: 1280, margin: '0 auto', padding: '24px 40px 36px',
  fontSize: 11, letterSpacing: '0.1em', textTransform: 'uppercase', color: T.soft,
  borderTop: `1px solid ${T.line}`,
};
