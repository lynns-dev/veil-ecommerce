import React from 'react';
import { loadStripe } from '../lib/stripeJs';
import { exposedExperiments } from '../lib/experiments';
import { paymentFetch } from '../lib/paymentFetch';
import { T } from '../lib/theme';
import { canConfirmWalletShipping } from '../lib/stripeExpressCheckout';

const LOADING_DISPLAY_MS = 12000;
const hiddenMount = { position: 'absolute', left: 0, right: 0, top: 0, opacity: 0, pointerEvents: 'none' };

export default function ExpressStripeCheckout({ amount, items, discountCode, freeShipping, getContext, disabled, onBusy, onAvailable, onSettled }) {
  const [display, setDisplay] = React.useState(null);
  const [error, setError] = React.useState('');
  const mount = React.useRef(null);
  const latest = React.useRef(null);
  const key = JSON.stringify([amount, items.map(i => [i.id, i.quantity, i.price]), discountCode, freeShipping]);
  const enabled = Boolean(process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY &&
    process.env.NEXT_PUBLIC_STRIPE_EXPRESS_EARLY_ENABLED !== 'false' &&
    items.length && Number.isFinite(amount) && amount > 0);
  const startup = !enabled ? 'unavailable' : display?.key === key ? display.startup : 'loading';
  const available = startup === 'ready';
  const loading = startup === 'loading';
  latest.current = { key, amount, items, discountCode, freeShipping, getContext, disabled, onBusy, onAvailable, onSettled };

  React.useEffect(() => {
    const pk = process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY;
    const order = latest.current;
    setDisplay(null);
    setError('');
    order.onAvailable?.(false);
    if (!enabled) {
      order.onSettled?.();
      return;
    }

    const controller = new AbortController();
    let closed = false;
    let confirming = false;
    let finished = false;
    let express;
    let stopWatchingLayout = () => {};
    const current = () => !closed && latest.current.key === key;
    const active = () => current() && !finished;
    const dispose = () => {
      stopWatchingLayout();
      const old = express;
      express = undefined;
      old?.destroy();
    };
    const settled = (shown, reason = 'load-error') => {
      if (!active()) return;
      finished = true;
      clearTimeout(loadingDeadline);
      stopWatchingLayout();
      if (!shown) {
        controller.abort();
        dispose();
      }
      setDisplay({ key, startup: shown ? 'ready' : reason });
      latest.current.onAvailable?.(shown);
      latest.current.onSettled?.();
    };
    // Clear only the cue, not Stripe or its session. A late wallet can still appear.
    const loadingDeadline = setTimeout(() => {
      if (!active()) return;
      setDisplay({ key, startup: 'startup-timeout' });
      latest.current.onSettled?.();
    }, LOADING_DISPLAY_MS);

    function mountWallet(sdk, actionsReady, retried = false) {
      if (!active() || !mount.current) return;
      dispose();
      const element = sdk.createExpressCheckoutElement({ buttonHeight: 48, layout: { maxColumns: 3, maxRows: 2 } });
      express = element;
      const thisMount = () => active() && express === element;
      const recover = (reason) => {
        if (!thisMount() || confirming) return;
        // Reuse the same verified Session rather than submitting another request.
        if (retried) { settled(false, reason); return; }
        try { mountWallet(sdk, actionsReady, true); } catch { settled(false); }
      };
      element.on('ready', event => {
        if (!thisMount()) return;
        if (!Object.values(event.availablePaymentMethods || {}).some(value => value === true)) {
          settled(false, 'not-eligible');
          return;
        }
        // Eligibility can arrive before Stripe expands the iframe. Observe the
        // real row instead of remounting when an initially short frame is measured.
        const host = mount.current;
        let frame;
        let actionsLoaded = false;
        const checkRow = () => {
          if (!thisMount() || !host || confirming) return;
          const nextFrame = host.querySelector('iframe[title="Secure express checkout frame"]') || host.querySelector('iframe');
          if (nextFrame !== frame) {
            if (frame) resize.unobserve(frame);
            frame = nextFrame;
            if (frame) resize.observe(frame);
          }
          if (actionsLoaded && frame?.getBoundingClientRect().height >= 24) settled(true);
        };
        stopWatchingLayout();
        if (!host) return;
        const resize = new ResizeObserver(checkRow);
        const mutations = new MutationObserver(checkRow);
        stopWatchingLayout = () => {
          resize.disconnect();
          mutations.disconnect();
          stopWatchingLayout = () => {};
        };
        resize.observe(host);
        mutations.observe(host, { childList: true, subtree: true });
        actionsReady.then(loaded => {
          if (!thisMount()) return;
          if (loaded.type !== 'success') { settled(false, 'sdk-error'); return; }
          actionsLoaded = true;
          checkRow();
        }).catch(() => { if (thisMount()) settled(false, 'sdk-error'); });
        checkRow();
      });
      element.on('loaderror', () => recover('frame-error'));
      element.on('confirm', async event => {
        if (!current() || express !== element || confirming || latest.current.disabled) {
          event.paymentFailed?.({ reason: 'fail' });
          return;
        }
        if (!canConfirmWalletShipping(event)) {
          event.paymentFailed?.({ reason: 'invalid_shipping_address', message: 'Check the delivery address saved in your wallet, or pay by card.' });
          setError('Check the delivery address saved in your wallet, or pay by card.');
          return;
        }
        confirming = true;
        setError('');
        latest.current.onBusy?.(true);
        try {
          const loaded = await actionsReady;
          if (!current() || express !== element || loaded.type !== 'success') {
            event.paymentFailed?.({ reason: 'fail' });
            return;
          }
          const { actions } = loaded;
          const result = await actions.confirm({ expressCheckoutConfirmEvent: event });
          if (result.type === 'error') throw new Error(result.error.message);
          if (result.type !== 'success' || !result.session?.id) throw new Error('Could not verify this payment. Check your wallet before trying again.');
          window.location.assign(`/stripe-return?session_id=${encodeURIComponent(result.session.id)}`);
        } catch (err) {
          event.paymentFailed?.({ reason: 'fail' });
          if (!closed) setError(err.message || 'Express payment did not complete. Please try again or pay by card.');
        } finally {
          confirming = false;
          if (!closed) latest.current.onBusy?.(false);
        }
      });
      element.mount(mount.current);
    }

    async function initialize() {
      // Start both independent jobs now. Stripe.js may already be warm from the cart.
      const stripe = loadStripe().catch(err => {
        if (!active()) throw err;
        return loadStripe();
      });
      const session = paymentFetch('/api/stripe/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Veil-Stripe-Routing': 'v1' },
        signal: controller.signal,
        body: JSON.stringify({
          ...order.getContext(), checkoutFlow: 'express', amount: order.amount,
          items: order.items, discountCode: order.discountCode, freeShipping: order.freeShipping,
          shippingProtection: 0, experiments: exposedExperiments(),
          experimentDevice: window.matchMedia('(max-width: 760px)').matches ? 'mobile' : 'desktop',
        }),
      }).then(async response => {
        if (!response.ok) throw new Error('Express checkout is unavailable.');
        return response.json();
      });
      const [Stripe, { clientSecret, publishableKey }] = await Promise.all([stripe, session]);
      if (!active()) return;
      if (!clientSecret) { settled(false, 'missing-session'); return; }
      const sdk = Stripe(publishableKey || pk).initCheckoutElementsSdk({ clientSecret });
      const actionsReady = sdk.loadActions();
      // Start the frame while Stripe prepares its confirmation actions.
      try {
        mountWallet(sdk, actionsReady);
      } finally {
        const loaded = await actionsReady;
        if (loaded.type !== 'success') settled(false, 'sdk-error');
      }
    }

    initialize().catch(err => settled(false, err?.message === 'Express checkout is unavailable.' ? 'session-error' : 'load-error'));
    return () => {
      closed = true;
      controller.abort();
      clearTimeout(loadingDeadline);
      dispose();
      if (confirming) order.onBusy?.(false);
    };
  }, [key, enabled]);

  // The real Stripe mount stays measurable underneath the placeholders.
  // Reserve the same row for the skeleton and the eventual wallet buttons.
  const visible = available || loading;
  return <div style={{ position: 'relative' }}><section aria-label="Express checkout" aria-hidden={!visible} data-checkout-state={startup} aria-busy={loading || undefined}
    style={visible ? { marginBottom: 24 } : hiddenMount}>
    <p style={{ fontSize: 18, fontWeight: 700, lineHeight: '24px', color: T.ink, textAlign: 'center', margin: '0 0 12px' }}>
      {loading ? <span role="status">Loading express checkout…</span> : 'Express checkout'}
    </p>
    <div style={{ position: 'relative' }}>
      {loading && <div className="express-skeleton" aria-hidden="true"><span /><span /></div>}
      <div ref={mount} aria-hidden={!available} inert={available ? undefined : ''} style={available ? { minHeight: 56 } : { ...hiddenMount, minHeight: 56 }} />
    </div>
    {error && <p role="alert" style={{ margin: '8px 0', color: '#a13d2b' }}>{error}</p>}
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginTop: 16, color: T.soft, fontSize: 12 }}>
      <span style={{ flex: 1, height: 1, background: T.line }} /><span>OR</span><span style={{ flex: 1, height: 1, background: T.line }} />
    </div>
    <style jsx>{`
      .express-skeleton {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        align-items: center;
        gap: 8px;
        height: 56px;
      }
      .express-skeleton span {
        height: 48px;
        border-radius: 6px;
        background: #dedede;
        animation: veil-express-pulse 1.5s ease-in-out infinite alternate;
      }
      @keyframes veil-express-pulse {
        from { opacity: 0.58; }
        to { opacity: 1; }
      }
      @media (prefers-reduced-motion: reduce) {
        .express-skeleton span { animation: none; }
      }
    `}</style>
  </section></div>;
}
