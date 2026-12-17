// Synthetic-data tests only. Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

async function load(env) {
  for (const k of ['VERCEL_REGION', 'US_ONLY_VERIFIED_HOSTS', 'NODE_ENV']) delete process.env[k];
  Object.assign(process.env, env);
  return import(`../lib/us-residency.js?${Math.random()}`);
}

test('US region accepted', async () => { const m = await load({ VERCEL_REGION: 'iad1', NODE_ENV: 'production' }); assert.equal(m.runtimeIsUs(), true); });
test('non-US region rejected', async () => { const m = await load({ VERCEL_REGION: 'fra1', NODE_ENV: 'production' }); assert.throws(() => m.assertUsRuntime()); });
test('missing region in production rejected', async () => { const m = await load({ NODE_ENV: 'production' }); assert.equal(m.runtimeIsUs(), false); });
test('unlisted host denied by default', async () => { const m = await load({ VERCEL_REGION: 'iad1', NODE_ENV: 'production' }); assert.throws(() => m.assertPiiEgressAllowed('https://api.example.com/v1')); });
test('listed host allowed from US runtime only', async () => {
  let m = await load({ VERCEL_REGION: 'iad1', NODE_ENV: 'production', US_ONLY_VERIFIED_HOSTS: 'api.example.com' });
  assert.doesNotThrow(() => m.assertPiiEgressAllowed('https://api.example.com/v1'));
  m = await load({ VERCEL_REGION: 'fra1', NODE_ENV: 'production', US_ONLY_VERIFIED_HOSTS: 'api.example.com' });
  assert.throws(() => m.assertPiiEgressAllowed('https://api.example.com/v1'));
});
