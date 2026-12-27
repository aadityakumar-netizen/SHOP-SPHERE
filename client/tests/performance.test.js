import test from 'node:test';
import assert from 'node:assert/strict';
import { createRazorpayLoader, RAZORPAY_SDK_URL } from '../src/utils/loadRazorpay.js';
import { singleFlight } from '../src/utils/singleFlight.js';
import { routeTitle } from '../src/utils/routePresentation.js';

function sdkFixture(timeoutMs = 1000) {
  const scripts = [];
  let Gateway;
  const load = createRazorpayLoader({
    document: {
      createElement(tag) { assert.equal(tag, 'script'); return { remove() { this.removed = true; } }; },
      head: { appendChild(script) { scripts.push(script); } },
    },
    getConstructor: () => Gateway, timeoutMs,
  });
  return { load, scripts, initialize() { Gateway = function Razorpay() {}; return Gateway; } };
}
test('payment SDK is lazy, concurrent calls share one script, and initialized SDK is reused', async () => {
  const { load, scripts, initialize } = sdkFixture();
  assert.equal(scripts.length, 0);
  const first = load();
  assert.equal(first, load());
  assert.equal(scripts.length, 1);
  assert.equal(scripts[0].src, RAZORPAY_SDK_URL);
  assert.equal(scripts[0].async, true);
  const gateway = initialize();
  scripts[0].onload();
  assert.equal(await first, gateway);
  assert.equal(await load(), gateway);
  assert.equal(scripts.length, 1);
});
test('SDK network and initialization failures remove failed scripts and allow retry', async () => {
  const { load, scripts, initialize } = sdkFixture();
  const first = load();
  scripts[0].onerror();
  await assert.rejects(first, /Could not load/);
  assert.equal(scripts[0].removed, true);
  const second = load();
  scripts[1].onload();
  await assert.rejects(second, /did not initialize/);
  assert.equal(scripts[1].removed, true);
  const third = load();
  const gateway = initialize();
  scripts[2].onload();
  assert.equal(await third, gateway);
});
test('SDK timeout is bounded and retryable', async () => {
  const { load, scripts, initialize } = sdkFixture(15);
  await assert.rejects(load(), /too long/);
  assert.equal(scripts[0].removed, true);
  const next = load();
  const gateway = initialize();
  scripts[1].onload();
  assert.equal(await next, gateway);
});
test('public reads coalesce only while in flight, refresh afterwards, and recover from failure', async () => {
  let calls = 0;
  const read = singleFlight(async () => {
    calls++;
    if (calls === 2) throw new Error('temporary outage');
    return calls;
  });
  const first = read();
  assert.equal(read(), first);
  assert.equal(await first, 1);
  const second = read();
  assert.equal(read(), second);
  await assert.rejects(second, /temporary outage/);
  assert.equal(await read(), 3);
});
test('page titles identify routes, never disclose record identifiers, and handle unknown paths', () => {
  assert.match(routeTitle('/'), /^ShopSphere/);
  for (const [path, label] of [['/kit','Smart Kit Builder'], ['/products/','Browse products'], ['/products/secret','Product details'], ['/orders/secret','Order details'], ['/admin','Admin dashboard'], ['/unknown','Page not found']]) {
    assert.equal(routeTitle(path), label + ' | ShopSphere');
  }
});
