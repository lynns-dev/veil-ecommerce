// Issues a full refund through whichever processor actually took the
// payment, then marks the order refunded. The client already has the full
// order object on screen (from GET /api/admin/orders), so it just passes
// back the ids needed to refund — no extra KV lookup required before
// calling the payment API. This route is admin-only (protected by
// middleware.js's session check on /api/admin/*).

import { getMigrationStripe } from '../../../../lib/stripeCheckoutServer';
import { stripeKV } from '../../../../lib/stripeCheckout';
import { getStripe } from '../../../../lib/stripeServer';
import { refundCapture } from '../../../../lib/paypal';
import { refundCharge as refundQuickBooksCharge } from '../../../../lib/qbPaymentsServer';
import { refundCharge as refundBankfulCharge } from '../../../../lib/bankfulServer';
import { refundCharge as refundSquareCharge } from '../../../../lib/squareServer';
import { refundWalletOrder as refundShopifyOrder } from '../../../../lib/shopPayWallet';
import { refundCharge as refundAmazonPayCharge } from '../../../../lib/amazonPay';
import { refundPayment as refundAfterpayPayment } from '../../../../lib/afterpay';
import { updateOrderStatus } from '../../../../lib/analyticsStore';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  try {
    const { orderId, processor, captureId, amount } = req.body || {};
    if (!orderId || !processor) return res.status(400).json({ error: 'Missing order id or processor' });

    if (processor === 'stripe') {
      if (typeof orderId !== 'string' || !/^pi_[a-zA-Z0-9]+$/.test(orderId)) {
        return res.status(400).json({ error: 'Invalid Stripe payment identifier' });
      }
      const destination = await stripeKV(['GET', `stripe:payment-account:${orderId}`]) === 'destination';
      const stripe = destination ? getMigrationStripe() : getStripe();
      if (destination) {
        const payment = await stripe.paymentIntents.retrieve(orderId);
        const origin = process.env.STRIPE_CHECKOUT_ORIGIN?.replace(/\/$/, '');
        if (!origin || payment.metadata?.origin !== origin || payment.status !== 'succeeded') {
          return res.status(409).json({ error: 'Stripe payment does not match a paid Veil order' });
        }
      }
      await stripe.refunds.create({ payment_intent: orderId });
    } else if (processor === 'paypal') {
      if (!captureId) return res.status(400).json({ error: 'Missing PayPal capture id — this order predates refund support.' });
      await refundCapture(captureId);
    } else if (processor === 'quickbooks') {
      if (!amount) return res.status(400).json({ error: 'Missing order amount — QuickBooks refunds require the amount to refund.' });
      await refundQuickBooksCharge(orderId, amount);
    } else if (processor === 'bankful') {
      if (!amount) return res.status(400).json({ error: 'Missing order amount — Bankful refunds require the amount to refund.' });
      await refundBankfulCharge(orderId, amount);
    } else if (processor === 'square') {
      if (!amount) return res.status(400).json({ error: 'Missing order amount — Square refunds require the amount to refund.' });
      await refundSquareCharge(orderId, amount);
    } else if (processor === 'shopify') {
      if (!amount) return res.status(400).json({ error: 'Missing order amount — Shop Pay refunds require the amount to refund.' });
      await refundShopifyOrder(orderId, amount);
    } else if (processor === 'amazon_pay') {
      if (!amount) return res.status(400).json({ error: 'Missing order amount — Amazon Pay refunds require the amount to refund.' });
      await refundAmazonPayCharge(orderId, amount);
    } else if (processor === 'afterpay') {
      if (!amount) return res.status(400).json({ error: 'Missing order amount — Afterpay refunds require the amount to refund.' });
      await refundAfterpayPayment(orderId, amount);
    } else {
      return res.status(400).json({ error: `Don't know how to refund a "${processor}" order.` });
    }

    const updated = await updateOrderStatus(orderId, { status: 'refunded' });
    if (!updated) return res.status(404).json({ error: 'Refunded, but could not find the order to update its status.' });
    return res.status(200).json({ order: updated });
  } catch (err) {
    console.error('Order refund error:', err);
    return res.status(500).json({ error: err.message });
  }
}
