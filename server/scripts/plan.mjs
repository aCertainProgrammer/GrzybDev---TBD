import { readFile } from 'node:fs/promises';
import { buildPlan, readEvents, toPlanResponse } from '../dist/index.js';

try {
  const eventsFile = process.argv[2] ?? new URL('../examples/events.json', import.meta.url);
  const requestFile = process.argv[3] ?? new URL('../examples/request.json', import.meta.url);
  const [events, request] = await Promise.all([eventsFile, requestFile].map(async path => JSON.parse(await readFile(path, 'utf8'))));
  const plan = buildPlan(request, readEvents(events));
  console.log(JSON.stringify(toPlanResponse(plan), null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
