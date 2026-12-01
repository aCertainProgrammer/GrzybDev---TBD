import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { loadEnv } from './env.mjs';

/** Wait for GraphQL and imported GTFS agencies, not just an open TCP port. */
export async function waitForOtp({
  endpoint,
  timeoutMs = 900_000,
  intervalMs = 2_000,
  requestTimeoutMs = 5_000,
  fetchImpl = globalThis.fetch,
  onRetry = () => {},
  onReady = () => {},
} = {}) {
  const url = new URL(endpoint);
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new TypeError('OTP_URL must use http or https.');
  }
  for (const [name, value] of Object.entries({ timeoutMs, intervalMs, requestTimeoutMs })) {
    if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647) {
      throw new TypeError(`${name} must be a positive integer no greater than 2147483647.`);
    }
  }
  const deadline = Date.now() + timeoutMs;
  let lastError = 'no response';
  let attempt = 0;
  while (Date.now() < deadline) {
    attempt += 1;
    try {
      const remaining = Math.max(1, deadline - Date.now());
      const response = await fetchImpl(url.href, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ query: '{ agencies { gtfsId name } routes { gtfsId mode } }' }),
        signal: AbortSignal.timeout(Math.min(requestTimeoutMs, remaining)),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = await response.json();
      if (payload?.errors?.length) throw new Error(JSON.stringify(payload.errors));
      if (!Array.isArray(payload?.data?.agencies) || payload.data.agencies.length === 0) {
        throw new Error('No imported GTFS agencies. Check the graph and build logs.');
      }
      if (!Array.isArray(payload?.data?.routes) || payload.data.routes.length === 0) {
        throw new Error('No imported GTFS routes. The graph may be empty or outdated.');
      }
      if (Date.now() > deadline) throw new Error('Response arrived after the deadline.');
      onReady({ agencies: payload.data.agencies, routes: payload.data.routes });
      return payload.data.agencies;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      onRetry({ attempt, error: lastError });
    }
    const remaining = deadline - Date.now();
    if (remaining > 0) await sleep(Math.min(intervalMs, remaining));
  }
  throw new Error(
    `OTP not ready after ${timeoutMs / 1000}s. Last error: ${lastError}. ` +
    'Check: docker compose logs --tail 100 otp. Also check OTP_URL, OTP_PORT and available RAM.',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await loadEnv();
    if (process.env.OTP_ENABLED !== 'true') throw new Error('Routing OTP jest wyłączony (OTP_ENABLED).');
    if (process.argv.includes('--check-enabled')) process.exit(0);
    const endpoint = process.env.OTP_URL ?? 'http://localhost:8080/otp/gtfs/v1';
    const seconds = Number(process.env.OTP_WAIT_TIMEOUT_SECONDS ?? '900');
    if (!Number.isSafeInteger(seconds) || seconds <= 0) {
      throw new TypeError('OTP_WAIT_TIMEOUT_SECONDS must be a positive integer.');
    }
    console.log('Sprawdzanie gotowości OTP.');
    let routes = [];
    const agencies = await waitForOtp({
      endpoint,
      timeoutMs: seconds * 1000,
      onReady: result => { routes = result.routes; },
      onRetry: ({ attempt, error }) => {
        if (attempt === 1 || attempt % 10 === 0) console.log(`OTP is starting; retrying GraphQL connection: ${error}`);
      },
    });
    console.log(`OTP GraphQL ready. Imported agencies: ${agencies.length}; routes: ${routes.length}; tram lines: ${routes.filter(x => x.mode === 'TRAM').length}.`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
