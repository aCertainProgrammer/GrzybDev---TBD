import { readFile } from 'node:fs/promises';
import { createAddressResolver, configuredGeocoder, normalizeEvent, buildPlanAsync, createOtpTravelProvider, readEvents, toPlanResponse } from '../dist/index.js';
import { loadEnv } from './env.mjs';
try {
  await loadEnv();
  const args = process.argv.slice(2).filter(arg => !arg.startsWith('--'));
  const [events, request] = await Promise.all([
    args[0] ?? new URL('../examples/events.json', import.meta.url),
    args[1] ?? new URL('../examples/request.json', import.meta.url),
  ].map(async p => JSON.parse(await readFile(p, 'utf8'))));
  const feed = readEvents(events).map(normalizeEvent).filter(Boolean);
  const geocoder = configuredGeocoder(process.env.GEOCODER_URL);
  const response = await buildPlanAsync(request, feed, {
    addressResolver:createAddressResolver(feed, geocoder),
    travelProvider: createOtpTravelProvider({ endpoint: process.env.OTP_URL,
      localTransitAgencyIds:process.env.LOCAL_TRANSIT_AGENCY_IDS?.split(',').map(s=>s.trim()).filter(Boolean) }),
    allowUnknownTransportPrices: !process.argv.includes('--require-known-transport-prices'),
    requireVerifiedAccessibleRoutes: true,
  });
  console.log(JSON.stringify(toPlanResponse(response), null, 2));
} catch (error) { console.error(error.message); process.exitCode = 1; }
