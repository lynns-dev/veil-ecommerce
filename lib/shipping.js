// Use the pre-discount merchandise subtotal in integer cents. Exactly $50
// still pays standard shipping; the first eligible subtotal is $50.01.
export const FREE_SHIPPING_THRESHOLD = 50;
export const STANDARD_SHIPPING = 3;
export const FREE_SHIPPING_LABEL = `Free shipping over $${FREE_SHIPPING_THRESHOLD}`;

export function shippingFor(subtotal) {
  const subtotalCents = Math.round(Number(subtotal) * 100);
  return subtotalCents > FREE_SHIPPING_THRESHOLD * 100 ? 0 : STANDARD_SHIPPING;
}
