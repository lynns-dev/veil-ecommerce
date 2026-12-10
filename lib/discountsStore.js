// Checkout discount codes, stored in the same KV store as everything else
// so they can be managed from /admin without a code change + redeploy.
// Seeded once with the original hardcoded codes on first read if the store
// is empty. type: 'percent' (value = percent off) or 'fixed' (value = dollars off).

const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;
const KEY = 'discounts';
const JINGLE15 = { code: 'JINGLE15', type: 'percent', value: 15 };

export function isJingle15(code) {
  return typeof code === 'string' && code.trim().toUpperCase() === JINGLE15.code;
}

function withManagedDiscounts(stored) {
  const discounts = withVeteransSale(stored).filter(d => !d.disabled);
  // Make the authorized holiday code available on existing and fresh
  // stores. An admin can replace it or remove it; a stored removal is
  // respected instead of being silently added back on the next read.
  return stored.some(d => isJingle15(d.code)) ? discounts : [...discounts, JINGLE15];
}

const SEED_DISCOUNTS = [
  { code: 'WELCOME10', type: 'percent', value: 10 },
  { code: 'VEIL5', type: 'fixed', value: 5 },
];

function assertConfigured() {
  if (!KV_URL || !KV_TOKEN) {
    throw new Error('KV_REST_API_URL / KV_REST_API_TOKEN are not set.');
  }
}

async function saveDiscounts(discounts) {
  assertConfigured();
  const res = await fetch(`${KV_URL}/set/${KEY}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${KV_TOKEN}` },
    body: JSON.stringify(discounts),
  });
  if (!res.ok) throw new Error('Failed to save discount codes.');
}

function withVeteransSale(discounts) {
  // A seasonal code must never survive its window if an admin saved the list.
  discounts = discounts.filter(d => d.code.toUpperCase() !== 'VETERANS15');
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  if (today >= '2026-11-10' && today <= '2026-11-12') {
    return [...discounts.filter(d => d.code.toUpperCase() !== 'VETERANS15'), { code: 'VETERANS15', type: 'percent', value: 15 }];
  }
  return discounts;
}

async function getStoredDiscounts() {
  assertConfigured();
  const res = await fetch(`${KV_URL}/get/${KEY}`, { headers: { Authorization: `Bearer ${KV_TOKEN}` } });
  const data = await res.json();
  if (data.result) return JSON.parse(data.result);
  await saveDiscounts(SEED_DISCOUNTS);
  return SEED_DISCOUNTS;
}

export async function getDiscounts() {
  return withManagedDiscounts(await getStoredDiscounts());
}

export async function addDiscount(discount) {
  const existing = await getStoredDiscounts();
  const withoutDupe = existing.filter((d) => d.code.toLowerCase() !== discount.code.toLowerCase());
  const updated = [...withoutDupe, discount];
  await saveDiscounts(updated);
  return withManagedDiscounts(updated);
}

export async function removeDiscount(code) {
  const existing = await getStoredDiscounts();
  const updated = existing.filter((d) => d.code.toLowerCase() !== code.toLowerCase());
  if (isJingle15(code)) updated.push({ code: JINGLE15.code, disabled: true });
  await saveDiscounts(updated);
  return withManagedDiscounts(updated);
}
