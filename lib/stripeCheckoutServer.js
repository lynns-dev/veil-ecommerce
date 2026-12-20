import Stripe from 'stripe';
let client;
export function getCheckoutStripe() {
 const key = process.env.STRIPE_CHECKOUT_SECRET_KEY;
 if (!key) throw new Error('Stripe Checkout is not configured.');
 if (!client) client = new Stripe(key);
 return client;
}

let migrationClient;
export const stripeMigrationEnabled = () => process.env.STRIPE_MIGRATION_ENABLED === 'true';
export function getMigrationStripe() {
  const key = process.env.STRIPE_MIGRATION_SECRET_KEY;
  if (!key) throw new Error('Destination Stripe account is not configured.');
  if (!migrationClient) migrationClient = new Stripe(key);
  return migrationClient;
}
export function getNewStripeCheckout(supportsDestination) {
  if (!supportsDestination || !stripeMigrationEnabled()) return { stripe: getCheckoutStripe(), route: 'legacy' };
  const mode = process.env.STRIPE_CHECKOUT_MODE;
  const publicKey = process.env.NEXT_PUBLIC_STRIPE_MIGRATION_PUBLISHABLE_KEY;
  const secretKey = process.env.STRIPE_MIGRATION_SECRET_KEY;
  if (!['live', 'test'].includes(mode) || !publicKey?.startsWith(`pk_${mode}_`) ||
      !['rk', 'sk'].some(prefix => secretKey?.startsWith(`${prefix}_${mode}_`)) ||
      !process.env.STRIPE_MIGRATION_WEBHOOK_SECRET?.startsWith('whsec_') ||
      process.env.STRIPE_MIGRATION_WEBHOOK_SECRET === process.env.STRIPE_CHECKOUT_WEBHOOK_SECRET) {
    throw new Error('Destination Stripe checkout requires matching-mode keys and a distinct signing secret.');
  }
  return { stripe: getMigrationStripe(), route: 'destination', publicKey };
}
