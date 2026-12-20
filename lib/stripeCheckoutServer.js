import Stripe from 'stripe';
let client;
export function getCheckoutStripe() {
 const key = process.env.STRIPE_CHECKOUT_SECRET_KEY;
 if (!key) throw new Error('Stripe Checkout is not configured.');
 if (!client) client = new Stripe(key);
 return client;
}

let migrationClient;
let migrationClientKey;
export const stripeMigrationEnabled = () => process.env.STRIPE_MIGRATION_ENABLED === 'true';
export function getMigrationStripe() {
  const key = process.env.STRIPE_MIGRATION_SECRET_KEY;
  if (!key) throw new Error('Destination Stripe account is not configured.');
  if (!migrationClient || migrationClientKey !== key) {
    migrationClient = new Stripe(key);
    migrationClientKey = key;
  }
  return migrationClient;
}
let destinationReadiness;
async function verifyDestinationReadiness(stripe, expectedId, mode) {
  const now = Date.now();
  if (destinationReadiness?.stripe === stripe && destinationReadiness.id === expectedId &&
      destinationReadiness.mode === mode && destinationReadiness.expiresAt > now) {
    return destinationReadiness.result;
  }
  const check = { stripe, id: expectedId, mode, expiresAt: now + 30_000 };
  check.result = (async () => {
    // Passing null retrieves the account that owns the configured API key,
    // not a separately retrievable connected account.
    const account = await stripe.accounts.retrieve(null, {}, { timeout: 5000, maxNetworkRetries: 0 });
    if (account?.id !== expectedId) throw new Error('Destination Stripe account does not match configuration.');
    if (mode === 'live' && (account.charges_enabled !== true || account.payouts_enabled !== true)) {
      throw new Error('Destination Stripe account cannot accept live charges and payouts.');
    }
  })().catch(error => {
    if (destinationReadiness === check) destinationReadiness = undefined;
    throw error;
  });
  destinationReadiness = check;
  await check.result;
}

export async function getNewStripeCheckout(supportsDestination) {
  if (!supportsDestination || !stripeMigrationEnabled()) return { stripe: getCheckoutStripe(), route: 'legacy' };
  const mode = process.env.STRIPE_CHECKOUT_MODE;
  const publicKey = process.env.NEXT_PUBLIC_STRIPE_MIGRATION_PUBLISHABLE_KEY;
  const secretKey = process.env.STRIPE_MIGRATION_SECRET_KEY;
  const expectedId = process.env.STRIPE_MIGRATION_ACCOUNT_ID;
  if (!['live', 'test'].includes(mode) || !/^acct_[a-zA-Z0-9]+$/.test(expectedId || '') || !publicKey?.startsWith(`pk_${mode}_`) ||
      !['rk', 'sk'].some(prefix => secretKey?.startsWith(`${prefix}_${mode}_`)) ||
      !process.env.STRIPE_MIGRATION_WEBHOOK_SECRET?.startsWith('whsec_') ||
      process.env.STRIPE_MIGRATION_WEBHOOK_SECRET === process.env.STRIPE_CHECKOUT_WEBHOOK_SECRET) {
    throw new Error('Destination Stripe checkout requires matching-mode keys and a distinct signing secret.');
  }
  const stripe = getMigrationStripe();
  await verifyDestinationReadiness(stripe, expectedId, mode);
  return { stripe, route: 'destination', publicKey };
}
