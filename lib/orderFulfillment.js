import { recordWalletTestPurchase } from './shopPayExperiment';
// Shared post-payment side effects for every checkout path (Bankful today;
// Stripe/PayPal/QuickBooks historically): order ledger entry, funnel
// counters, admin push notification, and the server-side Meta Purchase
// event (lib/metaPurchase.js). Failures here
// are logged but never thrown — a successful charge/capture must not be
// undone or reported as failed just because a notification write hiccuped.

import { recordOrder, incrementEvent, logEvent } from './analyticsStore';
import { sendPushToAdmins } from './webPush';
import { getBrowserContext } from './metaCapi';
import { initialMetaRecord, sendOrderPurchase } from './metaPurchase';
import { recordLead } from './checkoutLeadsStore';
import { notifyOrderReceived } from './email/orderHooks';
import { recordJourneyStep } from './journeys';
import { nextOrderNumber } from './orderNumbers';

// Meta's own Pixel sets this first-party cookie the instant it sees fbclid
// in the URL, independent of our own client-side capture (lib/attribution.js)
// -- a useful fallback when that capture is missing or got lost (ad blocker
// delaying our script, a race on a very fast redirect, etc). Format is
// fb.<subdomain_index>.<creation_time>.<fbclid>. This can't fix the more
// common gap of someone clicking the ad in an in-app browser and buying
// later in a different one entirely — no first-party signal survives that
// hop, only Meta's own device/account-graph matching can.
function fallbackAttributionFromCookies(req) {
  const fbc = req?.cookies?._fbc;
  if (!fbc) return null;
  const parts = fbc.split('.');
  const fbclid = parts.length >= 4 ? parts.slice(3).join('.') : null;
  return fbclid ? { fbclid } : null;
}

export async function fulfillOrder({ id, amount, items, eventId, url, req, paymentMethod, attribution, email, shipping, processor, captureId, shippingProtection, sessionId, browser: capturedBrowser }) {
  // capturedBrowser: the shopper's browser details saved earlier, for the
  // paths where this request isn't theirs (Shop Pay's webhook and its
  // reconciliation cron). Everywhere else the request is the shopper's own.
  const browser = capturedBrowser || (processor === 'shopify' || processor === 'stripe' ? {} : getBrowserContext(req));
  if (processor !== 'stripe') await recordWalletTestPurchase(sessionId, Number(amount)).catch(err => console.error('Shop Pay experiment purchase tracking failed:', err.message));
  // Short #1001-style number shown in admin, the shipping email and the
  // push notification (lib/orderNumbers.js). Null only if KV is unreachable.
  const orderNumber = await nextOrderNumber();
  const order = {
    id, orderNumber, amount, items,
    paymentMethod: paymentMethod || 'Unknown',
    attribution: attribution || fallbackAttributionFromCookies(req) || null,
    createdAt: new Date().toISOString(),
    email: email || '',
    shipping: shipping || null,
    processor: processor || null,
    captureId: captureId || null,
    // Amount the shopper paid for the optional shipping-protection add-on
    // (pages/checkout.jsx, pages/offer3.jsx), 0/absent if they didn't buy
    // it — lets support tell at a glance whether an order is covered for
    // reshipment/refund if it's lost, damaged, or stolen in transit.
    shippingProtection: shippingProtection || 0,
    status: 'paid',
  };

  // Sent before anything else and on its own, so a failure in the ledger or
  // notification work below can never stop Meta hearing about a real sale.
  // The outcome is saved on the order (order.meta); an order Meta didn't
  // accept is retried by pages/api/meta/resend-purchases.js.
  const meta = await sendOrderPurchase(order, initialMetaRecord({ orderId: id, eventId, url, browser, sessionId }));

  try {
    await recordOrder({ ...order, meta });
    await incrementEvent('purchase');
    // Ends this visitor's path in admin's Paths tab (lib/journeys.js). Only
    // recorded when the request came from the shopper's own browser — a
    // server-to-server caller (Shop Pay's webhook) carries no visitor cookie.
    await recordJourneyStep(req, { sessionId, label: 'Purchase', value: amount });
    await logEvent('purchase', { amount });
    // Whether or not this person ever triggered the abandoned-checkout
    // capture (lib/checkoutLeadsStore.js), a completed order always ends
    // with them recorded as a converted lead, not left stuck as 'abandoned'.
    if (email) {
      await recordLead({ email, cart: items, source: processor, status: 'purchased' });
      // Tells this store's email system (lib/email/orderHooks.js) this
      // checkout converted, so it stops the abandoned_checkout automation
      // for this subscriber instead of emailing someone who already paid.
      await notifyOrderReceived(email);
    }
    const itemCount = items.length;
    await sendPushToAdmins({
      title: 'New order',
      body: `${orderNumber ? `#${orderNumber} · ` : ''}$${Number(amount).toFixed(2)} — ${itemCount} item${itemCount === 1 ? '' : 's'}`,
      url: '/admin',
    });
  } catch (err) {
    console.error('Order/analytics recording failed:', err);
  }
}
