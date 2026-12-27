import { checkoutPromotionForCode } from '../../lib/checkoutPromotion';
import { findPromo, bogoDiscount, BOGO_CODE, BOGO_NO_STACK } from '../../lib/promos';
import { getProductById } from '../../lib/products';
// Public endpoint checkout calls to validate a discount code. Deliberately
// doesn't expose the full code list (unlike a plain GET-all would) — only
// confirms whether the specific submitted code is valid.

import { getDiscounts } from '../../lib/discountsStore';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { code, checkout, cart } = req.body || {};
  if (typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ valid: false });
  }

  try {
    const canonical = Array.isArray(cart) ? cart.map(line => {
      const product = getProductById(line?.id);
      return product && { id: product.id, price: product.price, quantity: line.quantity };
    }).filter(Boolean) : [];
    if (bogoDiscount(canonical)) return res.status(200).json({ valid: false, blockedByBogo: true, message: BOGO_NO_STACK });
    if (code.trim().toUpperCase() === BOGO_CODE) return res.status(200).json({ valid: false });
    const promo = findPromo(code);
    if (promo) return res.status(200).json({ valid: true, code: promo.code, type: promo.type, value: promo.value });
    const discounts = await getDiscounts();
    const match = discounts.find((d) => d.code.toLowerCase() === code.trim().toLowerCase());
    if (!match) {
      const fallback = checkout === true
        ? checkoutPromotionForCode(code) : null;
      return res.status(200).json(fallback ? { valid: true, ...fallback } : { valid: false });
    }
    return res.status(200).json({ valid: true, code: match.code, type: match.type, value: match.value });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
