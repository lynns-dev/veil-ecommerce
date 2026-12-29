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

// New Year's BOGO — one-time date window, Pacific time. The synthetic code
// is an internal quote identifier, never a code a shopper must enter.
export const BOGO_CODE = 'NEWYEAR-BOGO50';
export const BOGO_BANNER = 'New Year Sale Extended: Buy One, Get One 50% Off Fragrances · Automatic · No Additional Codes · Ends Jan 4';
// Concise announcement bar copy; cart details retain the full promotion terms.
export const BOGO_ANNOUNCEMENT = 'Buy ONE, Get one 50% OFF • Automatic • Ends 1/4';
export const BOGO_NO_STACK = 'Buy One, Get One 50% Off is applied automatically and cannot be combined with discount codes.';
const BOGO_START = Date.parse('2026-12-26T00:00:00-08:00');
const BOGO_END = Date.parse('2027-01-05T00:00:00-08:00');
const BOGO_ELIGIBLE = new Set(['original', 'citron', 'grand-jar', 'violette']);
export function bogoIsActive(now = Date.now()) {
  return Number(now) >= BOGO_START && Number(now) < BOGO_END;
}
// Input prices must be canonical catalog prices for server-side quotes.
// Sort descending, pair adjacent units and discount the lower of each pair.
// Work in cents so mixed quantities and half-cent rounding agree everywhere.
export function bogoDiscount(items = [], now = Date.now()) {
  if (!bogoIsActive(now) || !Array.isArray(items)) return null;
  const units = [];
  for (const item of items) {
    if (!BOGO_ELIGIBLE.has(item?.id)) continue;
    const price = Math.round(Number(item.price) * 100);
    if (!Number.isSafeInteger(price) || price <= 0 || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 20) continue;
    for (let q = 0; q < item.quantity; q++) units.push(price);
  }
  units.sort((a, b) => b - a);
  let savings = 0;
  for (let i = 1; i < units.length; i += 2) savings += Math.round(units[i] / 2);
  return savings ? { code: BOGO_CODE, type: 'fixed', value: savings / 100, automaticBogo: true } : null;
}
