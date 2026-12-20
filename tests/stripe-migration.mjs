import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const env = { STRIPE_CHECKOUT_MODE: 'test', STRIPE_CHECKOUT_SECRET_KEY: 'rk_test_legacy',
  STRIPE_CHECKOUT_WEBHOOK_SECRET: 'whsec_legacy', STRIPE_CHECKOUT_ORIGIN: 'https://veilpuff.com' };
const reads = [], refunds = [], fulfillments = [];
let account = { id: 'acct_Fixture', charges_enabled: true, payouts_enabled: true };
let accountReads = 0;
let paymentOrigin = env.STRIPE_CHECKOUT_ORIGIN, savedRoute = 'destination';
function Stripe(key) {
  const name = key === 'rk_test_legacy' ? 'legacy' : 'destination';
  return { key, accounts: { retrieve: async id => {
      assert.equal(id, null, 'Identify the API key owner without an account override');
      accountReads++;
      return account;
    } }, refunds: { create: async ({payment_intent}) => refunds.push([name,payment_intent]) },
    paymentIntents: { retrieve: async id => { reads.push([name,id]); return { status:'succeeded', metadata:{origin:paymentOrigin} }; } },
    webhooks: { constructEvent: (body, signature, secret) => {
      assert.equal(signature, 'fixture-signature');
      assert.equal(secret, env.STRIPE_MIGRATION_WEBHOOK_SECRET);
      return JSON.parse(body.toString());
    } }
  };
}
const context = vm.createContext({ process:{env}, Stripe, Buffer,
  console:{error(){}}, stripeKV:async command => {
    assert.equal(command[0], 'GET');
    assert.ok(command[1].startsWith('stripe:payment-account:'));
    return savedRoute;
  },
  getStripe: () => Stripe('rk_test_legacy'),
  completeStripeSession: async (...args) => fulfillments.push(args),
  updateOrderStatus: async (id, patch) => ({id, ...patch}),
});
const source = p => fs.readFileSync(p, 'utf8').replace(/^import .*;\n/gm,'').replaceAll('export default async function handler','async function handler').replaceAll('export ','');
vm.runInContext(source('lib/stripeCheckoutServer.js')+'\nglobalThis.newCheckout = getNewStripeCheckout;',context);
assert.equal((await context.newCheckout(true)).route,'legacy');
assert.equal(accountReads,0);
env.STRIPE_MIGRATION_ENABLED = 'true';
assert.equal((await context.newCheckout(false)).route,'legacy','Old assets must keep receiving legacy sessions');
await assert.rejects(context.newCheckout(true),/matching-mode/);
Object.assign(env, { STRIPE_MIGRATION_ACCOUNT_ID:'acct_Fixture', STRIPE_MIGRATION_SECRET_KEY:'rk_test_destination', NEXT_PUBLIC_STRIPE_MIGRATION_PUBLISHABLE_KEY:'pk_test_destination', STRIPE_MIGRATION_WEBHOOK_SECRET:'whsec_destination' });
assert.equal((await context.newCheckout(true)).stripe.key,'rk_test_destination');
assert.equal((await context.newCheckout(true)).publicKey,'pk_test_destination');
env.NEXT_PUBLIC_STRIPE_MIGRATION_PUBLISHABLE_KEY='pk_live_wrong_mode';
await assert.rejects(context.newCheckout(true),/matching-mode/);
env.NEXT_PUBLIC_STRIPE_MIGRATION_PUBLISHABLE_KEY='pk_test_destination';
assert.equal(accountReads,1, 'Account checks are cached briefly for hot checkout');
env.STRIPE_MIGRATION_ACCOUNT_ID='acct_Wrong';
await assert.rejects(context.newCheckout(true),/does not match/);
env.STRIPE_MIGRATION_WEBHOOK_SECRET=env.STRIPE_CHECKOUT_WEBHOOK_SECRET;
await assert.rejects(context.newCheckout(true),/distinct signing secret/);
Object.assign(env, { STRIPE_MIGRATION_ACCOUNT_ID:'acct_Fixture', STRIPE_CHECKOUT_MODE:'live', STRIPE_MIGRATION_SECRET_KEY:'rk_live_destination', NEXT_PUBLIC_STRIPE_MIGRATION_PUBLISHABLE_KEY:'pk_live_destination', STRIPE_MIGRATION_WEBHOOK_SECRET:'whsec_destination' });
account.charges_enabled=false;
await assert.rejects(context.newCheckout(true),/cannot accept live charges and payouts/);
account.charges_enabled=true;
account.payouts_enabled=false;
await assert.rejects(context.newCheckout(true),/cannot accept live charges and payouts/);
account.payouts_enabled=true;
assert.equal((await context.newCheckout(true)).route,'destination');
delete env.STRIPE_MIGRATION_ENABLED;
assert.equal((await context.newCheckout(true)).route,'legacy');

function response(){ return {code:null, payload:null, status(code){this.code=code;return this;},json(payload){this.payload=payload;return this;},end(){return this;}}; }
vm.runInContext(source('pages/api/stripe/migration-webhook.js')+'\nglobalThis.destinationWebhook = handler;',context);
const eventRequest = (origin, signature) => ({method:'POST',headers:{'stripe-signature':signature},
  async *[Symbol.asyncIterator](){yield JSON.stringify({type:'checkout.session.completed',data:{object:{metadata:{origin}}}});} });
assert.equal((await context.destinationWebhook(eventRequest(env.STRIPE_CHECKOUT_ORIGIN,'wrong'),response())).code,400);
const other = response();
await context.destinationWebhook(eventRequest('https://other.test','fixture-signature'),other);
assert.equal(other.payload.ignored,true);
assert.equal(fulfillments.length,0);
const paid = response();
await context.destinationWebhook(eventRequest(env.STRIPE_CHECKOUT_ORIGIN,'fixture-signature'),paid);
assert.equal(paid.code,200);
assert.equal(fulfillments[0][2],'destination','Destination webhooks must work after rollback');
vm.runInContext(source('pages/api/admin/orders/refund.js')+'\nglobalThis.refundOrder = handler;',context);
const request={method:'POST',body:{orderId:'pi_testpayment',processor:'stripe'}};
assert.equal((await context.refundOrder(request,response())).code,200);
assert.deepEqual(refunds,[['destination','pi_testpayment']]);
paymentOrigin='https://other.test';
assert.equal((await context.refundOrder(request,response())).code,409);
assert.equal(refunds.length,1);
savedRoute=null;
assert.equal((await context.refundOrder(request,response())).code,200);
assert.deepEqual(refunds.at(-1),['legacy','pi_testpayment']);
assert.equal(reads.length,2);
console.log('Stripe migration routing, rollback, signature and refund isolation passed without external calls.');
