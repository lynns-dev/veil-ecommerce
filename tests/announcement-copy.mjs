// Verify the hydrated announcement uses the exact copy as a single slide;
// no real browser, marketing event, or payment request is involved.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const require = createRequire(import.meta.url);
const { transformSync } = require('next/dist/compiled/babel/core');
const context = vm.createContext({ console });
const promo = new vm.SourceTextModule(await readFile('lib/promos.js', 'utf8'), { context });
await promo.link(() => { throw Error('Unexpected promo dependency'); }); await promo.evaluate();
const { code } = transformSync(await readFile('components/AnnouncementBar.jsx', 'utf8'), {
  filename: 'AnnouncementBar.jsx', babelrc: false, configFile: false,
  presets: [[require.resolve('next/babel'), { 'preset-env': { modules: false, targets: { node: 'current' } }, 'preset-react': { runtime: 'classic' } }]],
});
let values, index;
const React = {
  useState: () => [values[index++], () => {}], useEffect() {},
  createElement: (type, props, ...children) => ({ type, props, children }),
};
const theme = { T: { white: '#fff', ink: '#000', dline: '#999' } };
const component = new vm.SourceTextModule(code, { context });
await component.link(spec => {
  if (spec.includes('/promos')) return promo;
  const entries = spec === 'react' ? { default: React } : spec.includes('/theme') ? theme
    : spec.includes('/shipping') ? { FREE_SHIPPING_LABEL: 'Free shipping' }
    : spec.startsWith('@babel/runtime/') ? { default: require('next/dist/compiled/' + spec) }
    : spec.includes('styled-jsx') ? { default: () => null }
    : (() => { throw Error('Unexpected dependency: ' + spec); })();
  return new vm.SyntheticModule(Object.keys(entries), function() { for (const [k,v] of Object.entries(entries)) this.setExport(k,v); }, { context });
});
await component.evaluate();
const render = bogo => { values = [null, bogo, 0]; index = 0; return component.namespace.default({}); };
const collect = n => Array.isArray(n) ? n.flatMap(collect) : n && typeof n === 'object' ? (n.type === 'span' ? n.children : n.children.flatMap(collect)) : [];
const active = render(true);
assert.deepEqual(Array.from(collect(active)), ['Buy ONE, Get one 50% OFF • Automatic • Ends 1/4']);
assert.equal(active.props.style.textTransform, 'none', 'preserve user-approved mixed case on all widths');
assert.ok(Array.from(collect(render(false))).includes('15% off with code VEIL15'), 'normal rotation automatically resumes outside BOGO');
console.log('PASS exact announcement copy, exact capitalization and sole offer during BOGO; ordinary rotation retained outside BOGO.');
