// Run with the real backend and `npm start` in frontend already running.
// This smoke test verifies HTTP forwarding, not route planning or live OTP.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const config = JSON.parse(await readFile(new URL('../src/proxy.conf.json', import.meta.url), 'utf8'));
const frontend = (process.env.FRONTEND_URL || 'http://localhost:4200').replace(/\/+$/, '');
const backend = (process.env.BACKEND_URL || config['/api/**'].target).replace(/\/+$/, '');

async function jsonResponse(base, path, method, body) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  assert.match(response.headers.get('content-type') ?? '', /application\/json/,
    `${method} ${base}${path}: expected backend JSON, not the Angular HTML page`);
  return { status: response.status, body: await response.json() };
}

try {
  for (const [method, path, payload, expected] of [
    ['GET', '/api/plan', undefined, 405],
    ['POST', '/api/plan', {}, 400],
    ['GET', '/api/proxy-check-missing', undefined, 404],
  ]) {
    const direct = await jsonResponse(backend, path, method, payload);
    const proxied = await jsonResponse(frontend, path, method, payload);
    assert.equal(direct.status, expected);
    assert.deepEqual(proxied, direct, `${method} ${path}: proxy must preserve HTTP status and JSON`);
    console.log(`OK ${method} ${path}: ${expected} JSON, identical through the proxy`);
  }
  console.log('Proxy forwarding verified. Event data and live OTP must be checked separately.');
} catch (error) {
  console.error('Proxy check failed:', error instanceof Error ? error.message : String(error));
  console.error(`Expected frontend at ${frontend} and backend at ${backend}. Start both and restart ng serve after changing its proxy config.`);
  process.exitCode = 1;
}
