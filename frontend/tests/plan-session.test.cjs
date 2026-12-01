const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const fixture = require('./fixtures/backend-plan.demo.json');
const build = process.env.PLAN_SESSION_TEST_BUILD;
const { adaptPlanResponse } = require(join(build, 'utils/plan-response.adapter.js'));
const {
  PLAN_SESSION_KEY, PLAN_SESSION_MAX_AGE, readPlanSession, writePlanSession, clearPlanSession,
} = require(join(build, 'utils/plan-session.storage.js'));
const now = 1760000000000;
const request = { user_context: {
  language: 'pl', start_location: { query: 'Zaspa', lat: 54.3912, lng: 18.6041 },
  date: '2026-12-01', time_window: { start: '12:00', end: '20:00' },
  car_available: false, has_transit_pass: false, has_bike_or_scooter: false,
  budget_pln: 50, tags: ['sport', 'muzyka'], indoor_only: false,
  accessibility_needs: { avoid_stairs: false, avoid_transfers: false, stroller_friendly: false, induction_loop: false },
} };
const plan = adaptPlanResponse(fixture);
const snapshot = { request, plan };
function memory() {
  const map = new Map();
  return { getItem: key => map.get(key) ?? null, setItem: (key, value) => map.set(key, value), removeItem: key => map.delete(key) };
}
function saved(value = snapshot) { const store = memory(); assert.equal(writePlanSession(store, value, now), true); return store; }
function restore(store, interests = request.user_context.tags, time = now) { return readPlanSession(store, interests, time); }
function tamper(store, fn) { const data = JSON.parse(store.getItem(PLAN_SESSION_KEY)); fn(data); store.setItem(PLAN_SESSION_KEY, JSON.stringify(data)); }
test('full server plan and original request survive reload', () => assert.deepEqual(restore(saved(), undefined, now + 1000), snapshot));
test('no stored plan', () => assert.equal(restore(memory()), null));
test('empty interests are allowed', () => { const r = structuredClone(request); r.user_context.tags = []; assert.deepEqual(restore(saved({ request:r, plan }), []), { request:r, plan }); });
test('interest order does not matter', () => assert.deepEqual(restore(saved(), ['muzyka', 'sport']), snapshot));
test('changed interests invalidate plan', () => { const s = saved(); assert.equal(restore(s, ['sport']), null); assert.equal(s.getItem(PLAN_SESSION_KEY), null); });
test('missing saved profile invalidates plan', () => { const s = saved(); assert.equal(restore(s, null), null); assert.equal(s.getItem(PLAN_SESSION_KEY), null); });
test('expiration removes snapshot', () => { const s = saved(); assert.equal(restore(s, undefined, now + PLAN_SESSION_MAX_AGE), null); assert.equal(s.getItem(PLAN_SESSION_KEY), null); });
test('future timestamp invalidates snapshot', () => assert.equal(restore(saved(), undefined, now - 1), null));
test('corrupt JSON is ignored and removed', () => { const s = memory(); s.setItem(PLAN_SESSION_KEY, '{'); assert.equal(restore(s), null); assert.equal(s.getItem(PLAN_SESSION_KEY), null); });
test('unknown version invalidates snapshot', () => { const s = saved(); tamper(s, v => v.version = 2); assert.equal(restore(s), null); });
test('invalid request date is rejected', () => { const s = saved(); tamper(s, v => v.request.user_context.date = '2026-02-31'); assert.equal(restore(s), null); });
test('invalid request range is rejected', () => { const s = saved(); tamper(s, v => v.request.user_context.time_window.end = '09:00'); assert.equal(restore(s), null); });
test('invalid coordinates are rejected', () => { const s = saved(); tamper(s, v => v.request.user_context.start_location.lat = 120); assert.equal(restore(s), null); });
test('invalid cached response rejected by existing API adapter', () => { const s = saved(); tamper(s, v => v.plan.timeline[0].start_date_time = 'bad'); assert.equal(restore(s), null); });
test('clear removes previous plan', () => { const s = saved(); clearPlanSession(s); assert.equal(restore(s), null); });
test('storage access denied never throws', () => { const fail = () => { throw Error('denied'); }; const s = { getItem: fail, setItem: fail, removeItem: fail }; assert.equal(restore(s), null); assert.equal(writePlanSession(s, snapshot, now), false); assert.doesNotThrow(() => clearPlanSession(s)); });
test('zero budget, null coordinates and accessibility choices are preserved', () => { const r = structuredClone(request); r.user_context.budget_pln = 0; r.user_context.start_location.lat = null; r.user_context.start_location.lng = null; r.user_context.accessibility_needs.avoid_stairs = true; assert.deepEqual(restore(saved({request:r, plan})), {request:r, plan}); });
test('latest successful plan replaces previous snapshot', () => { const s = saved(); const r = structuredClone(request); r.user_context.budget_pln = 100; assert.equal(writePlanSession(s, {request:r, plan}, now + 1), true); assert.deepEqual(restore(s, undefined, now + 2), {request:r, plan}); });

test('walking preferences and README bike flag survive reload', () => {
  const r = structuredClone(request); r.user_context.transport_preferences = {modes:['walk'], car_available:false}; r.user_context['scooter/bike available'] = false;
  assert.deepEqual(restore(saved({request:r,plan})),{request:r,plan});
});
test('explicit all-categories plan can be restored with saved interests', () => {
  const r = structuredClone(request); r.user_context.tags=[];
  assert.deepEqual(restore(saved({request:r,plan})),{request:r,plan});
});
