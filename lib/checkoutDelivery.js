import { walletShipping } from './stripeExpressCheckout';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function stripeDeliveryReady(email, shipping) {
  if (!shipping || !emailPattern.test(String(email || '').trim())) return false;
  return Boolean(walletShipping({
    name: shipping.name,
    address: {
      line1: shipping.address,
      line2: shipping.apt,
      city: shipping.city,
      state: shipping.state,
      postal_code: shipping.zip,
      country: shipping.state === 'PR' ? 'PR' : 'US',
    },
  }));
}

// Mirror Veil's published Shipping Policy; no promise for an unsupported or
// unresolved estimate, and no assumption that AK/HI are in the lower 48.
export function veilDeliveryEstimate(state) {
  if (state === 'PR') return 'Puerto Rico: 10 days or longer in transit (estimate).';
  if (!/^[A-Z]{2}$/.test(state || '') || state === 'AK' || state === 'HI') return '';
  return 'Estimated arrival: 3–5 business days from order.';
}
