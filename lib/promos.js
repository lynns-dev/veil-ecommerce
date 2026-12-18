// Black Friday 2026: November 16 through Cyber Monday, Pacific time.
// Shared by storefront announcements, coupon validation and payment quotes.
const START = Date.parse('2026-11-16T00:00:00-08:00');
const END = Date.parse('2026-12-01T00:00:00-08:00');
const CYBER_START = Date.parse('2026-11-29T00:00:00-08:00');
const CYBER_END = Date.parse('2026-12-01T00:00:00-08:00');
const CYBER_PROMO = { code: 'Cyber Monday', type: 'percent', value: 20,
  banner: 'Cyber Monday Sale — 20% off sitewide with code Cyber Monday' };

const PROMO = { code: 'BLACKFRIDAY20', type: 'percent', value: 20,
  banner: 'Black Friday Sale — 20% off sitewide with code BLACKFRIDAY20' };
const CHRISTMAS_START = Date.parse('2026-12-17T00:00:00-08:00');
const CHRISTMAS_END = Date.parse('2026-12-27T00:00:00-08:00');
const CHRISTMAS_PROMO = { code: 'JINGLE15', type: 'percent', value: 15, banner: '15% OFF WITH CODE JINGLE15' };
export function activePromos(now = Date.now()) {
  if (Number(now) >= CHRISTMAS_START && Number(now) < CHRISTMAS_END) return [{ ...CHRISTMAS_PROMO }];
  if (Number(now) >= CYBER_START && Number(now) < CYBER_END) return [{ ...CYBER_PROMO }];
  return Number(now) >= START && Number(now) < END ? [{ ...PROMO }] : [];
}
export function activePromo(now = Date.now()) { return activePromos(now)[0] || null; }
export function findPromo(code, now = Date.now()) {
  const promo = activePromo(now);
  const wanted = typeof code === 'string' ? code.trim().toLowerCase() : '';
  const acceptedCode = wanted === 'cybermonday' ? 'cyber monday' : wanted;
  return promo && acceptedCode === promo.code.toLowerCase() ? promo : null;
}
