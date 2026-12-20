import { isExcludedTraffic } from '../../../lib/ipFilter';
import { visitorIdFrom } from '../../../lib/journeys';
import { snapshotExperimentAttribution } from '../../../lib/stripeExperimentPurchase';
import crypto from 'crypto';
import { getNewStripeCheckout } from '../../../lib/stripeCheckoutServer';
import { validateCheckout } from '../../../lib/validateCheckout';
import { EXPRESS_COUNTRIES, walletSessionFields } from '../../../lib/stripeExpressCheckout';
import { getBrowserContext } from '../../../lib/metaCapi';
import { stripeCheckoutEnabled, stripeKV } from '../../../lib/stripeCheckout';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!stripeCheckoutEnabled()) return res.status(503).json({ error: 'Stripe checkout is not available.' });
  try {
    const origin = new URL(process.env.STRIPE_CHECKOUT_ORIGIN).origin;
    if (req.headers.origin !== origin) return res.status(403).json({ error: 'Checkout request origin not allowed.' });
    const body = req.body || {};
    const express = body.checkoutFlow === 'express';
    const delivery = body.checkoutFlow === 'delivery';
    const stripeCollectsDelivery = express || delivery;
    // Optional checkout phone is tied to its own newly issued session. It
    // never changes the payment, price, or Stripe-verified shipping address.
    if (body.checkoutFlow === 'delivery_phone') {
      const { deliveryReference, sessionId, phone } = body;
      if (typeof deliveryReference !== 'string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(deliveryReference) ||
          typeof sessionId !== 'string' || !/^cs_(test_|live_)?[a-zA-Z0-9_]+$/.test(sessionId) ||
          typeof phone !== 'string' || phone.length > 40) {
        return res.status(400).json({ error: 'Invalid delivery details.' });
      }
      const raw = await stripeKV(['GET', `stripe:pending:${deliveryReference}`]);
      const pending = raw && (typeof raw === 'string' ? JSON.parse(raw) : raw);
      if (pending?.delivery !== true || pending.origin !== origin || pending.stripeSessionId !== sessionId) {
        return res.status(404).json({ error: 'Checkout session not found.' });
      }
      await stripeKV(['SET', `stripe:delivery-phone:${deliveryReference}`, phone.trim(), 'EX', 60 * 60 * 24 * 30]);
      return res.status(200).json({ ok: true });
    }
    if (express && process.env.STRIPE_EXPRESS_EARLY_ENABLED === 'false') return res.status(503).json({ error: 'Express checkout is not available.' });
    const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const now = Date.now();
    const rateKey = `stripe:rate:${express ? 'express:' : delivery ? 'delivery:' : ''}${crypto.createHash('sha256').update(ip).digest('hex')}:${Math.floor(now / 3600000)}`;
    const rateStart = performance.now();
    const count = await stripeKV(['INCR', rateKey]);
    if (count === 1) await stripeKV(['EXPIRE', rateKey, 3600]);
    if (count > 20) {
      res.setHeader('Retry-After', String(Math.max(1, Math.ceil((3600000 - (now % 3600000)) / 1000))));
      return res.status(429).json({ error: 'Payment is temporarily unavailable. Your bag is saved.' });
    }
    const quoteStart = performance.now();
    let quote, walletFields;
    try {
      quote = stripeCollectsDelivery ? await validateCheckout({ ...body, shipping: undefined }) : await validateCheckout(body);
      if (express) walletFields = walletSessionFields(quote);
    } catch (e) { return res.status(400).json({ error: e.message }); }
    if (!stripeCollectsDelivery && (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email || '') || !body.shipping?.address || !body.shipping?.city || !body.shipping?.zip || !body.shipping?.state || !body.shipping?.name)) return res.status(400).json({ error: 'Enter your email and complete shipping address first.' });
    if (!origin.startsWith('https://')) throw new Error('Secure checkout origin required');
    const sessionStart = performance.now();
    const reference = crypto.randomUUID();
    const experimentTrackingExcluded = isExcludedTraffic(req);
    const experimentAttribution = experimentTrackingExcluded ? null : snapshotExperimentAttribution(body.experiments, visitorIdFrom(req) || body.sessionId, body.experimentDevice);
    const { stripe, route, publicKey } = await getNewStripeCheckout(req.headers['x-veil-stripe-routing'] === 'v1');
    const pending = { ...(route === 'destination' ? { stripeAccountRoute: route } : {}), experimentTrackingExcluded, experimentAttribution, origin, amount: quote.total, items: quote.items, email: stripeCollectsDelivery ? null : body.email, shipping: stripeCollectsDelivery ? null : body.shipping, ...(express ? { express: true } : {}), ...(delivery ? { delivery: true } : {}), eventId: body.eventId, url: body.url, attribution: body.attribution, sessionId: body.sessionId, shippingProtection: Number(body.shippingProtection || 0), browser: getBrowserContext(req) };
    // A fresh express session can't be used until its client secret is returned.
    // Persist the order and session ID together before returning that secret.
    if (!express) {
      await stripeKV(['SET', `stripe:pending:${reference}`, JSON.stringify(pending), 'EX', 60 * 60 * 24 * 30]);
    }
    // Dashboard payment settings and Stripe's eligibility rules govern both checkout paths.
    const session = await stripe.checkout.sessions.create({ mode: 'payment', ui_mode: 'elements', client_reference_id: reference, ...(express ? { ...walletFields, expires_at: Math.floor(Date.now() / 1000) + 35 * 60 } : { ...(delivery ? { shipping_address_collection: { allowed_countries: [...EXPRESS_COUNTRIES] } } : { customer_email: body.email }), line_items: [{ price_data: { currency: 'usd', unit_amount: Math.round(quote.total * 100), product_data: { name: 'Your order', description: quote.items.map(i => `${i.quantity} × ${i.name}`).join(', ').slice(0, 500) } }, quantity: 1 }] }), return_url: `${origin}/stripe-return?session_id={CHECKOUT_SESSION_ID}`, metadata: { reference, origin }, payment_intent_data: { metadata: { reference, origin } } }, { idempotencyKey: reference, apiVersion: '2026-10-28.endive' });
    if (!['live', 'test'].includes(process.env.STRIPE_CHECKOUT_MODE) || session.livemode !== (process.env.STRIPE_CHECKOUT_MODE === 'live')) throw new Error('Stripe checkout mode mismatch');
    await stripeKV(['SET', `stripe:pending:${reference}`, JSON.stringify({ ...pending, stripeSessionId: session.id }), 'EX', 60 * 60 * 24 * 30]);
    if (express) {
      const duration = (start, end) => (end - start).toFixed(1);
      res.setHeader('Server-Timing', [
        `rate;dur=${duration(rateStart, quoteStart)}`,
        `quote;dur=${duration(quoteStart, sessionStart)}`,
        `session;dur=${duration(sessionStart, performance.now())}`,
      ].join(', '));
    }
    if (route === 'destination') {
      await stripeKV(['SET', `stripe:checkout-account:${session.id}`, route, 'EX', 60 * 60 * 24 * 30]);
    }
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ clientSecret: session.client_secret, sessionId: session.id, ...(publicKey ? { publishableKey: publicKey } : {}), ...(delivery ? { deliveryReference: reference } : {}) });
  } catch (e) { console.error('Stripe checkout session failed:', e.message); res.status(500).json({ error: 'Could not start secure checkout. Please refresh and try again.' }); }
}
