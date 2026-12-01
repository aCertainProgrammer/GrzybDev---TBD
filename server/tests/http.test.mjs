import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createApiServer } from '../scripts/server.mjs';
import { q, event, request, routes, option, sourceRequest, mockFetch, response, itinerary, rawLeg } from './transport-fixtures.mjs';
import { assertPlanContract } from './contract-helpers.mjs';
import { createOtpTravelProvider } from '../dist/index.js';

const goodProvider = async query => routes([option(query, 'walk'), option(query, 'transit', null, 5)]);
async function run(t, { provider = goodProvider, events = [event('TEST A', '12:30', '13:00')], gtfsCoverage = null } = {}) {
  const server = createApiServer({ provider, events, gtfsCoverage });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }));
  const root = `http://127.0.0.1:${server.address().port}`;
  return {
    root,
    post: (path, body, origin='http://localhost:4200') => fetch(root+path, {
      method: 'POST', headers: { 'content-type': 'application/json', origin }, body: JSON.stringify(body),
    }),
  };
}

test('HTTP: only POST /api/plan is exposed; no demo, health or transport pages', async t => {
  const {root, post} = await run(t);
  for (const path of ['/', '/demo.js', '/demo.css', '/example-request.json', '/example-transport.json',
    '/health', '/api/transport/options', '/unknown']) {
    for (const method of ['GET', 'POST']) {
      const res = method === 'POST' ? await post(path, {}) : await fetch(root+path);
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.match(res.headers.get('content-type'), /application\/json/);
      assert.equal((await res.json()).error, 'NOT_FOUND');
    }
  }
  const res = await fetch(root+'/api/plan');
  assert.equal(res.status, 405);
  assert.equal((await res.json()).error, 'METHOD_NOT_ALLOWED');
});

test('HTTP: POST /api/plan preserves original request and exact original response', async t => {
  const {post} = await run(t);
  const res = await post('/api/plan', sourceRequest);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  const plan = await res.json();
  assertPlanContract(plan);
  assert.equal(plan.summary.activities_count, 1);
  assert.equal('transport_connections' in plan, false);
  assert.equal('routing' in plan, false);
  assert.equal('car_available' in plan, false);
});

test('HTTP: CORS preflight exists only for /api/plan and matches Angular origin', async t => {
  const {root} = await run(t);
  const options = (path, origin) => fetch(root+path, {
    method: 'OPTIONS', headers: {origin, 'access-control-request-method': 'POST',
      'access-control-request-headers': 'content-type'},
  });
  const allowed = await options('/api/plan', 'http://localhost:4200');
  assert.equal(allowed.status, 204);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'http://localhost:4200');
  assert.equal(allowed.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  const other = await options('/', 'http://localhost:4200');
  assert.equal(other.status, 404);
  assert.equal((await other.json()).error, 'NOT_FOUND');
  const wrongOrigin = await options('/api/plan', 'https://example.invalid');
  assert.equal(wrongOrigin.headers.get('access-control-allow-origin'), null);
});

test('HTTP: unknown origin cannot read CORS response', async t => {
  const {post} = await run(t);
  const res = await post('/api/plan', request(), 'https://example.invalid');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('HTTP: invalid body and invalid options are rejected without inventing a plan', async t => {
  const {root, post} = await run(t);
  for (const payload of [{}, {user_context: null}, {...request(),planner_options:3},
    {...request(),planner_options:{allow_unknown_transport_prices:'yes'}},
    {...request(),events:[event('FORGED','12:30','13:00')]}]) {
    const res = await post('/api/plan', payload);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'INVALID_REQUEST');
  }
  const bad = await fetch(root+'/api/plan', {method:'POST', headers:{'content-type':'application/json'},body:'{ bad json'});
  assert.equal(bad.status, 400);
  assert.equal((await bad.json()).error, 'INVALID_REQUEST');
});

test('HTTP: a configured empty event file is a clear 503, not a successful empty schedule', async t => {
  const {post} = await run(t, {events: []});
  const res = await post('/api/plan', sourceRequest);
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error, 'NO_EVENTS_LOADED');
  assert.match(body.message, /EVENTS_FILE/);
  assert.equal('timeline' in body, false);
});

test('HTTP: no usable records is a 503, but legitimate no match is a 200 empty plan', async t => {
  const invalidServer = await run(t, {events: [{type:'activity',title:'bad',source:{url:null}}]});
  const invalid = await invalidServer.post('/api/plan', sourceRequest);
  assert.equal(invalid.status, 503);
  const {post} = await run(t);
  const unmatched = await post('/api/plan', request({date:'2026-12-03'}));
  assert.equal(unmatched.status, 200);
  const plan = await unmatched.json();
  assertPlanContract(plan);
  assert.equal(plan.summary.activities_count, 0);
  assert.deepEqual(plan.timeline, []);
});

test('HTTP: DEMO feed with 85 events yields a valid nonempty plan with a mock routing provider', async t => {
  const demo = JSON.parse(readFileSync(new URL('../examples/events.json', import.meta.url), 'utf8'));
  assert.equal(demo.length, 85);
  assert.ok(demo.every(e => e.title.includes('(DEMO)') && e.source.url.includes('example.org')));
  const {post} = await run(t, { events: demo, provider: async query => routes([option(query, 'walk')]) });
  const res = await post('/api/plan', sourceRequest);
  assert.equal(res.status, 200);
  const plan = await res.json();
  assertPlanContract(plan);
  assert.ok(plan.summary.activities_count > 0);
  assert.ok(plan.timeline.filter(x=>x.type==='activity').every(x=>x.title.includes('(DEMO)')));
});

test('HTTP: routing failure returns 503 not a fictional schedule', async t => {
  const provider = async () => ({ options: [], modes: [{ mode:'transit', status:'error', codes:['PROVIDER_ERROR'] }], warnings:['TEST failure'] });
  const {post} = await run(t, {provider});
  const res = await post('/api/plan', sourceRequest);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'ROUTING_UNAVAILABLE');
});

test('HTTP: OTP public transport adapter emits individual tram and bus legs only in contract timeline', async t => {
  const provider = createOtpTravelProvider(mockFetch(() => response([itinerary('transit', {
    numberOfTransfers:1, legs:[
      rawLeg('WALK','14:50','14:55'), rawLeg('TRAM','15:00','15:08',{route:{shortName:'TEST-8'}}),
      rawLeg('BUS','15:10','15:18',{route:{shortName:'TEST-100'}}), rawLeg('WALK','15:18','15:20'),
    ],
  })])));
  const events = [event('TEST MULTI','15:30','17:00')];
  const {post} = await run(t, {provider, events});
  const res = await post('/api/plan', {
    ...request({transport_preferences:{modes:['transit']}}),
    planner_options:{allow_unknown_transport_prices:true},
  });
  assert.equal(res.status, 200);
  const plan = await res.json();
  assertPlanContract(plan);
  assert.equal(plan.summary.activities_count, 1);
  assert.equal(plan.summary.has_unknown_prices, true);
  assert.deepEqual(plan.timeline.filter(x=>x.line).map(x=>x.line), ['TEST-8', 'TEST-100']);
  assert.equal(plan.timeline.some(x=>'steps' in x), false);
});

test('HTTP: GTFS date outside coverage gives 503, walk-only query still works', async t => {
  let calls = 0;
  const provider = async q => { calls++; return routes([option(q, 'walk')]); };
  const {post} = await run(t, {provider, gtfsCoverage:{service_start:'20261101',service_end:'20261130'}});
  let res = await post('/api/plan', sourceRequest);
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'GTFS_DATE_UNAVAILABLE');
  assert.equal(calls, 0);
  res = await post('/api/plan', request({transport_preferences:{modes:['walk']}}));
  assert.equal(res.status, 200);
  assert.ok(calls > 0);
  assertPlanContract(await res.json());
});
