import { readFile } from 'node:fs/promises';
import { buildPlanAsync, createOtpTravelProvider, readEvents, toPlanResponse } from '../dist/index.js';
import { loadEnv } from './env.mjs';
try {
  await loadEnv();
  const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
  const [events, request] = await Promise.all([
    args[0] ?? new URL('../examples/events.json', import.meta.url),
    args[1] ?? new URL('../examples/request.transport.json', import.meta.url),
  ].map(async p => JSON.parse(await readFile(p, 'utf8'))));
  const response = await buildPlanAsync(request, readEvents(events), {
    travelProvider: createOtpTravelProvider({ endpoint: process.env.OTP_URL }),
    allowUnknownTransportPrices: process.argv.includes('--allow-unknown-transport-prices'),
    requireVerifiedAccessibleRoutes: true,
  });
  console.log(JSON.stringify(toPlanResponse(response), null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
