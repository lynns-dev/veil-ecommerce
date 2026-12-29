// Render the shared checkout address component as the storefront would, with
// synthetic addresses and no external lookup or payment request.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');
const { transformSync } = require('next/dist/compiled/babel/core');
const context = vm.createContext({ console, setTimeout, clearTimeout });
const { code } = transformSync(await readFile('components/AddressFields.jsx', 'utf8'), {
  filename: 'AddressFields.jsx', babelrc: false, configFile: false,
  presets: [[require.resolve('next/babel'), { 'preset-env': { modules: false, targets: { node: 'current' } }, 'preset-react': { runtime: 'classic' } }]],
});
const wallet = new vm.SourceTextModule(await readFile('lib/stripeExpressCheckout.js', 'utf8'), { context });
await wallet.link(() => { throw Error('Unexpected dependency'); });
await wallet.evaluate();
const delivery = new vm.SourceTextModule(await readFile('lib/checkoutDelivery.js', 'utf8'), { context });
await delivery.link(() => wallet);
await delivery.evaluate();
const address = new vm.SourceTextModule(code, { context });
await address.link(spec => {
  const values = spec === 'react' ? { default: React }
    : spec.includes('/theme') ? { T: { ink: '#000', white: '#fff', line: '#ccc', soft: '#555' } }
    : spec.includes('addressAutocomplete') ? { fetchAddressSuggestions: async () => { throw Error('No external lookup'); } }
    : spec.startsWith('@babel/runtime/') ? { default: require('next/dist/compiled/' + spec) }
    : (() => { throw Error('Unexpected dependency: ' + spec); })();
  return new vm.SyntheticModule(Object.keys(values), function () {
    for (const [key, value] of Object.entries(values)) this.setExport(key, value);
  }, { context });
});
await address.evaluate();
const synthetic = { name: 'Test Recipient', address: '1 Example Way', apt: '', city: 'Los Angeles', state: 'CA', zip: '90001' };
for (const idPrefix of ['ship', 'bill', undefined]) {
  for (const value of [synthetic, { ...synthetic, phone: '' }, { ...synthetic, phone: '555-0100' }]) {
    const html = renderToStaticMarkup(React.createElement(address.namespace.default, { value, idPrefix, inputStyle: {}, onChange() {} }));
    assert.doesNotMatch(html, /Phone|autocomplete="[^\"]*tel|555-0100/i, 'phone is never shown in checkout address fields');
    for (const placeholder of ['Full name', 'Address', 'ZIP code']) assert.match(html, new RegExp(`placeholder="${placeholder}"`));
    assert.equal(delivery.namespace.stripeDeliveryReady('buyer@example.test', value), true, 'delivery can continue without phone');
  }
}
assert.equal(delivery.namespace.stripeDeliveryReady('buyer@example.test', { ...synthetic, zip: '' }), false, 'required delivery data remains enforced');
console.log('PASS actual checkout address component omits phone for shipping/billing/offer; required address and email validation succeeds with missing or blank phone.');

// Test the real Square handler with a mocked payment processor and fulfillment
// ledger. No Square token is sent and no physical order is created.
const squareContext = vm.createContext({ console, process: { env: {} } });
const orders = [];
const square = new vm.SourceTextModule(await readFile('pages/api/square-checkout.js', 'utf8'), { context: squareContext });
const mocks = {
  validateCheckout: { validateCheckout: async () => ({ total: 28, items: [{ id: 'test-item', price: 28, quantity: 1 }] }) },
  squareServer: { chargeCard: async () => ({ id: 'mock-charge', status: 'COMPLETED' }) },
  orderFulfillment: { fulfillOrder: async order => orders.push(order) },
  webPush: { sendPushToAdmins: async () => { throw Error('No push'); } },
};
await square.link(spec => {
  const values = mocks[spec.split('/').at(-1)];
  return new vm.SyntheticModule(Object.keys(values), function () {
    for (const [key, value] of Object.entries(values)) this.setExport(key, value);
  }, { context: squareContext });
});
await square.evaluate();
for (const shipping of [synthetic, { ...synthetic, phone: '' }, { ...synthetic, phone: '555-0100' }]) {
  const response = { status(code) { this.code = code; return this; }, json(data) { this.data = data; return this; } };
  await square.namespace.default({ method: 'POST', body: { token: 'synthetic-token', amount: 28, email: 'buyer@example.test', items: [{ id: 'test-item', price: 28, quantity: 1 }], shipping } }, response);
  assert.equal(response.code, 200);
  assert.equal(orders.at(-1).shipping.phone, shipping.phone || '', 'Square fulfillment preserves optional historical contact but accepts absent phone');
}
console.log('PASS phone-free Square checkout completes with synthetic charge and shipping record.');
