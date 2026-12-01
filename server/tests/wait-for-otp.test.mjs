import test from 'node:test';
import assert from 'node:assert/strict';
import { waitForOtp } from '../scripts/wait-for-otp.mjs';

const endpoint = 'http://127.0.0.1:8080/otp/gtfs/v1';
const ready = () => Response.json({ data: { agencies: [{ gtfsId: 'test', name: 'Synthetic agency' }], routes: [{ gtfsId: 'test:8', mode: 'TRAM' }] } });

test('readiness requires GraphQL agencies and sends the expected POST', async () => {
  const result = await waitForOtp({ endpoint, fetchImpl: async (url, init) => {
    assert.equal(url, endpoint);
    assert.equal(init.method, 'POST');
    assert.equal(JSON.parse(init.body).query, '{ agencies { gtfsId name } routes { gtfsId mode } }');
    assert.ok(init.signal instanceof AbortSignal);
    return ready();
  } });
  assert.equal(result[0].gtfsId, 'test');
});

test('retries HTTP errors, GraphQL errors, missing data and empty agencies', async () => {
  const responses = [new Response('unavailable', { status: 503 }),
    Response.json({ errors: [{ message: 'loading' }] }), Response.json({}),
    Response.json({ data: { agencies: [] } }), Response.json({ data: { agencies: [{gtfsId:'test'}], routes: [] } }), ready()];
  const retries = [];
  const result = await waitForOtp({ endpoint, intervalMs: 1,
    fetchImpl: async () => responses.shift(), onRetry: item => retries.push(item) });
  assert.equal(retries.length, 5);
  assert.equal(result.length, 1);
});

test('retries network errors and invalid JSON', async () => {
  let attempts = 0;
  await waitForOtp({ endpoint, intervalMs: 1, fetchImpl: async () => {
    attempts += 1;
    if (attempts === 1) throw new Error('connection refused');
    if (attempts === 2) return new Response('not json');
    return ready();
  } });
  assert.equal(attempts, 3);
});

test('reports last error when the total deadline expires', async () => {
  await assert.rejects(waitForOtp({ endpoint, timeoutMs: 30, intervalMs: 1,
    fetchImpl: async () => { throw new Error('connection refused'); } }), /Last error: connection refused/);
});

test('rejects invalid URLs and timeout settings before fetching', async () => {
  let called = false;
  const fetchImpl = async () => { called = true; return ready(); };
  await assert.rejects(waitForOtp({ endpoint: 'file:///tmp/otp', fetchImpl }), /http or https/);
  for (const timeoutMs of [0, -1, NaN, 0.5, Infinity, 2_147_483_648]) {
    await assert.rejects(waitForOtp({ endpoint, timeoutMs, fetchImpl }), /positive integer/);
  }
  assert.equal(called, false);
});

test('per-request timeout is bounded by the overall deadline', async () => {
  // AbortSignal.timeout is unref-ed; simulate the socket keeping Node alive.
  const keepAlive = setInterval(() => {}, 1000);
  try {
  await assert.rejects(waitForOtp({ endpoint, timeoutMs: 50, intervalMs: 1,
    requestTimeoutMs: 1000, fetchImpl: async (_url, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(new Error('request aborted')), { once: true });
    }) }), /Last error: request aborted/);
  } finally { clearInterval(keepAlive); }
});

test('readiness refuses an operator without any imported routes', async () => {
  await assert.rejects(waitForOtp({endpoint,timeoutMs:30,intervalMs:1,
    fetchImpl:async()=>Response.json({data:{agencies:[{gtfsId:'test'}],routes:[]}})}), /No imported GTFS routes/);
});
