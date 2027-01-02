import Head from 'next/head';
import React from 'react';
import { useRouter } from 'next/router';
import { CartProvider, useCart } from '../lib/useCart';
import { fbTrack } from '../lib/fbPixel';
import { ensureAdsPreference } from '../lib/metaConsent';
import { captureAttribution, getStoredAttribution, describeTrafficSource, fbcToSync, markFbcSynced } from '../lib/attribution';
import { getSessionId } from '../lib/session';
import { getCheckoutStage } from '../lib/checkoutStage';
import { IDLE_LIMIT_MS } from '../lib/presence';
import AdminFonts from '../components/AdminFonts';
import { ensureVisitorCookie, getVisitSource } from '../lib/visitTracking';
import SignupPopup from '../components/SignupPopup';
import ShopAssistant from '../components/ShopAssistant';
import AnnouncementBar from '../components/AnnouncementBar';

// The email/SMS signup popup (components/SignupPopup.jsx) is kept off
// checkout/admin/the ad-funnel pages — those already have their own
// single-minded call to action (place the order, review analytics), and a
// popup mid-checkout or mid-funnel would just compete with it. Its 10% off
// is WELCOME10 — shown on screen the moment they sign up
// (pages/api/email/signup.js) and sent again in the welcome email — so that
// code needs to exist in /admin's Discounts tab.
const SIGNUP_POPUP_EXCLUDED_PREFIXES = ['/birthday', '/admin', '/checkout', '/offer', '/switch-to-veil', '/success', '/amazon-pay', '/unsubscribe'];

// The browsing assistant (components/ShopAssistant.jsx) is kept off the same
// kinds of pages as the popup above, for the same reason. Its own off switch is
// separate so the two can be turned on and off independently — and it can be
// dropped sitewide here if the Anthropic key is ever pulled, without the
// launcher lingering on a chat that can't answer.
const ASSISTANT_EXCLUDED_PREFIXES = ['/admin', '/checkout', '/offer', '/switch-to-veil', '/success'];
// Hidden sitewide for now. Everything else (the component, its promo-code
// wiring, /api/chat) is left intact, so flipping this back to true is the
// only change needed to bring it back.
const ASSISTANT_ENABLED = false;

// The promo bar rides above every storefront page, rendered here rather than
// per-page so a new page can't quietly ship without it. Two exclusions:
//   - /admin isn't a storefront; it's the back office.
//   - /offer* and /switch-to-veil are deliberately chrome-free advertorials
//     (see pages/offer.jsx) with no Header or CartDrawer and a single
//     hand-off CTA. Dropping the site's own promo bar on top of them would
//     work against that design.
// Keep the Shopify-style Stripe checkout free of store announcements.
const STRIPE_ONLY = process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_ENABLED === 'true';
const ANNOUNCEMENT_EXCLUDED_PREFIXES = ['/admin', '/offer', '/switch-to-veil'];

const HEARTBEAT_MS = 10000;

// Fire-and-forget analytics pings live here (inside CartProvider, so it can
// read cart-open state) rather than duplicated across every page.
function Tracking() {
  const router = useRouter();
  const cart = useCart();
  const sessionIdRef = React.useRef(null);
  // Last field they actually focused on the current page, kept around
  // through a blur so admin's live view shows what they were last doing
  // instead of it going blank the instant they click away — cleared on
  // navigation since a field name from the previous page isn't meaningful.
  const lastActiveFieldRef = React.useRef(null);
  // When the visitor last did anything on the page (scroll, click, tap,
  // keypress, mouse movement, coming back to the tab). The Live view counts
  // someone as on the site only while this is recent — lib/presence.js.
  const lastActivityRef = React.useRef(Date.now());
  // Birthday inputs stay out of page-view, field-focus and recording setup.
  const isAdmin = router.pathname.startsWith('/admin') || router.pathname === '/birthday';

  React.useEffect(() => {
    const mark = () => { lastActivityRef.current = Date.now(); };
    const events = ['pointerdown', 'pointermove', 'keydown', 'scroll', 'wheel', 'touchstart'];
    events.forEach((name) => window.addEventListener(name, mark, { passive: true, capture: true }));
    return () => events.forEach((name) => window.removeEventListener(name, mark, { capture: true }));
  }, []);

  React.useEffect(() => {
    sessionIdRef.current = getSessionId();
    // Long-lived visitor id for admin's Paths tab (lib/journeys.js).
    if (!isAdmin) ensureVisitorCookie();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  React.useEffect(() => {
    lastActiveFieldRef.current = null;
  }, [router.pathname]);

  // Current view only after server permission; never replay previous actions.
  const lastPixelPage=React.useRef(null);
  React.useEffect(()=>{
    if(isAdmin){lastPixelPage.current=null;return;}
    if(!router.isReady)return;
    let cancelled=false;
    const page=router.asPath.split('#')[0];
    const existingOnly=/^\/(?:stripe-return|success|afterpay|amazon-pay)/.test(router.pathname);
    const check=()=>ensureAdsPreference(existingOnly).then(allowed=>{
      if(!cancelled&&allowed&&lastPixelPage.current!==page&&fbTrack('PageView'))lastPixelPage.current=page;
    }).catch(()=>{});
    check();const recheck=()=>ensureAdsPreference(existingOnly).catch(()=>{});window.addEventListener('focus',recheck);
    return ()=>{cancelled=true;window.removeEventListener('focus',recheck);};
  },[router.asPath,router.isReady,isAdmin,router.pathname]);

  // Which ad/campaign brought this visitor in — captured on every page load
  // so a landing page deep in the site (not just "/") still gets credit.
  React.useEffect(() => {
    if (isAdmin) return;
    captureAttribution();
  }, [router.asPath, isAdmin]);

  React.useEffect(() => {
    if (isAdmin) return;
    // source/campaign ride along on this first pageview of the session the
    // same way heartbeat.js sends them on every 10s ping — this is what
    // populates the admin's "past traffic" (last N visitors) list with
    // where each one actually came from, not just that they showed up.
    const { source, campaign } = describeTrafficSource(getStoredAttribution(), document.referrer);
    // The Meta click ID, once per visit, so the server can re-issue the _fbc
    // cookie with a lifetime the browser will honor (lib/metaClickId.js).
    const fbc = fbcToSync();
    fetch('/api/track/event', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // sessionId lets incrementEvent (lib/analyticsStore.js) dedupe this to
      // one count per visitor per day rather than once per page navigated
      // to — admin shows Visitors, not a raw hit counter.
      body: JSON.stringify({
        event: 'pageview', sessionId: getSessionId(),
        source, campaign, path: window.location.pathname,
        // For admin → Visitors: this page's URL parameters, where they came
        // from, and phone vs desktop.
        params: Object.fromEntries(new URLSearchParams(window.location.search)),
        referrer: document.referrer || undefined,
        device: window.matchMedia('(max-width: 760px)').matches ? 'Phone' : 'Desktop',
        // Where *this* visit came from (not the stored first ad click), for
        // admin's Paths tab — lib/visitTracking.js.
        visitSource: getVisitSource(),
        ...(fbc ? { fbc } : {}),
      }),
      keepalive: true,
    }).then((r) => { if (fbc && r.ok) markFbcSynced(fbc); }).catch(() => {});
  }, [router.asPath, isAdmin]);

  React.useEffect(() => {
    // The dashboard isn't a visit: an admin tab is exactly the kind of page
    // that gets left open for days, and it used to count itself as a
    // visitor the whole time.
    if (isAdmin) return undefined;

    const currentStage = () => {
      if (router.pathname === '/success') return 'purchased';
      // checkout.jsx/checkout-qb.jsx report their own step (see
      // lib/checkoutStage.js); fall back to the generic 'checkout' stage
      // for the brief window before that effect has run, or for
      // checkout-square.jsx, which is a single-page form with no steps.
      if (router.pathname === '/checkout' || router.pathname === '/checkout-qb') return getCheckoutStage() || 'checkout';
      if (router.pathname === '/checkout-square') return 'checkout';
      if (cart.open) return 'cart_open';
      return 'browsing';
    };

    // How far down the current page they've scrolled, 0-100 — recomputed
    // fresh on each 10s tick rather than via a scroll listener, consistent
    // with the rest of this heartbeat's "poll, don't stream" approach.
    const scrollPercent = () => {
      const doc = document.documentElement;
      const scrollable = doc.scrollHeight - doc.clientHeight;
      if (scrollable <= 0) return 100;
      const pct = (window.scrollY / scrollable) * 100;
      return Math.min(100, Math.max(0, Math.round(pct)));
    };

    // Which field they last focused on this page, e.g. for the live admin
    // view during checkout — same "sample on the 10s tick" approach as
    // scrollPercent() above rather than wiring up focus/blur listeners.
    // Square's card input lives in a cross-origin iframe, so this can only
    // ever see the plain HTML fields (name, address, email, etc.), never
    // card number/expiry/CVC. Sticks around through a blur (see
    // lastActiveFieldRef above) so the admin view shows what they were last
    // doing rather than going blank the moment they click away.
    const activeFieldLabel = () => {
      const el = document.activeElement;
      if (el && ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)) {
        const label = el.placeholder || el.getAttribute('aria-label') || el.name || el.id || null;
        if (label) lastActiveFieldRef.current = label;
      }
      return lastActiveFieldRef.current;
    };

    const sendHeartbeat = () => {
      if (!sessionIdRef.current) return;
      // Only while someone is actually here: the tab is in front, and they
      // have done something in the last few minutes. A page that is merely
      // open — a background tab, a window left overnight — goes quiet, and
      // picks back up on the next tick once they return.
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastActivityRef.current > IDLE_LIMIT_MS) return;
      const { source, campaign } = describeTrafficSource(getStoredAttribution(), document.referrer);
      fetch('/api/track/heartbeat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId: sessionIdRef.current,
          stage: currentStage(),
          path: window.location.pathname,
          source,
          campaign,
          scrollPct: scrollPercent(),
          activeField: activeFieldLabel(),
          lastActiveAt: lastActivityRef.current,
        }),
        keepalive: true,
      }).catch(() => {});
    };

    // Returning to the tab is itself activity, and shows up straight away
    // rather than on the next 10s tick.
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      lastActivityRef.current = Date.now();
      sendHeartbeat();
    };

    sendHeartbeat();
    const interval = setInterval(sendHeartbeat, HEARTBEAT_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [router.pathname, cart.open, isAdmin]);

  return null;
}

export default function App({ Component, pageProps }) {
  const router = useRouter();
  const signupPopupEnabled = !SIGNUP_POPUP_EXCLUDED_PREFIXES.some((p) => router.pathname.startsWith(p));
  const assistantEnabled = ASSISTANT_ENABLED
    && !ASSISTANT_EXCLUDED_PREFIXES.some((p) => router.pathname.startsWith(p));
  const showAnnouncement = !(STRIPE_ONLY && router.pathname === '/checkout') && !ANNOUNCEMENT_EXCLUDED_PREFIXES.some((p) => router.pathname.startsWith(p));

  return (
    <CartProvider automaticCheckoutDiscount={router.pathname === '/checkout' ? pageProps?.automaticCheckoutDiscount : null}>
      {router.pathname === '/checkout' && process.env.NEXT_PUBLIC_STRIPE_CHECKOUT_ENABLED === 'true' && process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY && (
        <Head>
          <link rel="preload" as="script" href="https://js.stripe.com/endive/stripe.js" />
        </Head>
      )}
      <Tracking />
      {router.pathname.startsWith('/admin') && <AdminFonts />}
      {showAnnouncement && <AnnouncementBar />}
      <div key={router.asPath} className="page-fade">
        <Component {...pageProps} />
      </div>
      <SignupPopup enabled={signupPopupEnabled} />
      <style jsx global>{`
        .page-fade {
          animation: page-fade-in 0.28s ease both;
        }
        @keyframes page-fade-in {
          from { opacity: 0; }
          to { opacity: 1; }
        }
        @media (prefers-reduced-motion: reduce) {
          .page-fade { animation: none; }
        }
      `}</style>
    </CartProvider>
  );
}
