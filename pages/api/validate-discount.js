import { checkoutPromotionForCode } from '../../lib/checkoutPromotion';
import { findPromo } from '../../lib/promos';
// Public endpoint checkout calls to validate a discount code. Deliberately
// doesn't expose the full code list (unlike a plain GET-all would) — only
// confirms whether the specific submitted code is valid.

import { getDiscounts } from '../../lib/discountsStore';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }

  const { code, checkout } = req.body || {};
  if (typeof code !== 'string' || !code.trim()) {
    return res.status(400).json({ valid: false });
  }

  try {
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
