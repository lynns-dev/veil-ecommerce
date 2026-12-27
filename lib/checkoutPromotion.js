// These two synthetic IDs are public checkout offers, not admin codes.
const PREFIX = 'VEIL-CHECKOUT-PROMOTION-';

export function checkoutPromotionForCode(code) {
  if (typeof code !== 'string' || !code.trim()) return null;
  const value = code.trim().includes('20') ? 20 : 15;
  return { code: PREFIX + value, type: 'percent', value, fallback: true };
}

export function getCheckoutPromotion(code) {
  return code === PREFIX + '20' || code === PREFIX + '15'
    ? checkoutPromotionForCode(code) : null;
}

export function checkoutDiscountLabel(discount) {
  return discount?.automaticBogo ? 'Buy One, Get One 50% Off' : discount?.fallback ? 'Checkout promotion' : discount?.code;
}
