# Veil embedded Stripe Checkout

Production has a dedicated restricted Checkout Sessions write key and signed checkout completion webhook. Existing Stripe refund credentials are preserved.

Stage server STRIPE_CHECKOUT_ENABLED=true with STRIPE_CHECKOUT_MODE=live and STRIPE_CHECKOUT_ORIGIN=https://veilpuff.com, keeping NEXT_PUBLIC_STRIPE_CHECKOUT_ENABLED=false and STRIPE_ONLY_ENABLED=false. Verify the unpaid embedded payment form mounts in the existing checkout and signature rejection, with no charge.

After readiness verification, activate NEXT_PUBLIC_STRIPE_CHECKOUT_ENABLED=true (Stripe-only UI) and STRIPE_ONLY_ENABLED=true (block new legacy payment initiation), then redeploy. Main checkout and offer3 retain shipping, discount, product choices; backup payment pages redirect to main. Legacy paid-payment reconciliation/refunds remain. No new payment may use a test-mode Session in live mode.

Publishable key: NEXT_PUBLIC_STRIPE_CHECKOUT_PUBLISHABLE_KEY must belong to the same account and mode as the dedicated secret. The embedded form keeps payment on-site; no hosted checkout redirect is used.

Secrets: STRIPE_CHECKOUT_SECRET_KEY and STRIPE_CHECKOUT_WEBHOOK_SECRET, production-only secret values. Endpoint /api/stripe/webhook listens to checkout.session.completed and checkout.session.async_payment_succeeded.

Tests: npm run build, node tests/stripe-checkout.mjs. A successful real payment has not been performed by this implementation task.

## Moving new Veil payments to a different Stripe account

Deploy the routing code with `STRIPE_MIGRATION_ENABLED` unset first. Keep the original checkout key pair, webhook and signing secret, and original operations key: they still handle previous payments. Do not replace them with the destination credentials. Veil uses its payment-intent routing records permanently, so retain the destination restricted key and webhook even if new session creation is switched back. A rollback after any destination sessions are created is a flag change with the routing code still deployed, not an older code rollback.

In the destination account, register the real storefront domain `veilpuff.com` for wallets. Configure an account-scoped snapshot endpoint at `https://veilpuff.com/api/stripe/migration-webhook` for `checkout.session.completed` and `checkout.session.async_payment_succeeded` only. Leave the existing endpoint alone. Store the destination endpoint-specific signing secret as `STRIPE_MIGRATION_WEBHOOK_SECRET`, its matching publishable key as `NEXT_PUBLIC_STRIPE_MIGRATION_PUBLISHABLE_KEY`, and the matching restricted key as `STRIPE_MIGRATION_SECRET_KEY` in Vercel, not in chat or source. Set `STRIPE_MIGRATION_ACCOUNT_ID` to the destination account’s exact `acct_…` ID. The restricted key needs permission to read its own Account, create/retrieve Checkout Sessions, read/update payment intents and charges for tracking, and create refunds. Verify the account and mode for both keys in Stripe: the runtime checks mode prefixes, the secret key owner’s exact account ID, and that live charges and payouts are enabled. Verify the publishable key belongs to that same account in Stripe before activation.

Before enabling new live sessions, validate in an isolated test-mode deployment with separate order storage: card and eligible wallet mount, same-account return, signed webhook fulfillment (including replay), and correct old/new refund and tracking account selection. Do not use test configuration or seeded orders in the production store. Confirm a rollback does not interrupt destination sessions. Finally enable `STRIPE_MIGRATION_ENABLED=true` and redeploy. Updated clients identify their routing support; older in-flight browser builds still receive legacy sessions. Signed notifications from another store are ignored; a valid signature, matching store origin, pending session identity, account route and amount are still required to fulfill. Do not disable legacy Stripe webhooks after launch without verifying all pending and historical operations are settled.
