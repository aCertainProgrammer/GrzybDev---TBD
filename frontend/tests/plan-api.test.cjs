const { test } = require('node:test');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const fixture = require('./fixtures/backend-plan.demo.json');
const build = process.env.PLAN_API_TEST_BUILD;
if (!build) throw new Error('Use: node scripts/test-plan-api.mjs');
const { adaptPlanResponse } = require(join(build, 'utils/plan-response.adapter.js'));
const input = () => structuredClone(fixture);

test('exact backend response retains all six timeline steps and order', () => {
  const plan = adaptPlanResponse(input());
  assert.equal(plan.hash, fixture.hash);
  assert.deepEqual(plan.summary, fixture.summary);
  assert.deepEqual(plan.weather, fixture.weather);
  assert.deepEqual(plan.timeline.map(s => s.type), ['break', 'transit', 'break', 'activity', 'activity', 'break']);
  assert.equal(plan.timeline[3].title, fixture.timeline[3].title);
  assert.equal(plan.timeline[4].title, fixture.timeline[4].title);
});
test('wall-clock times extracted without timezone conversion and dates retained', () => {
  const plan = adaptPlanResponse(input());
  for (let i = 0; i < plan.timeline.length; i++) {
    const step = plan.timeline[i], original = fixture.timeline[i];
    assert.equal(step.start_time, original.start_date_time.slice(11));
    assert.equal(step.end_time, original.end_date_time.slice(11));
    assert.equal(step.start_date_time, original.start_date_time);
    assert.equal(step.end_date_time, original.end_date_time);
  }
});
test('all steps get unique deterministic IDs even at the same coordinates', () => {
  const a = adaptPlanResponse(input()), b = adaptPlanResponse(input());
  const ids = a.timeline.map(s => s.id);
  assert.equal(new Set(ids).size, 6);
  assert.deepEqual(ids, b.timeline.map(s => s.id));
  assert.notEqual(a.timeline[3].id, a.timeline[4].id);
  assert.equal(a.timeline[3].location.lat, a.timeline[4].location.lat);
});
test('zero price, false flags, null line and zero transfers are preserved', () => {
  const plan = adaptPlanResponse(input());
  assert.equal(plan.timeline[3].cost.amount_pln, 0);
  assert.equal(plan.timeline[4].is_indoor, false);
  assert.equal(plan.timeline[1].line, null);
  assert.equal(plan.timeline[1].transfers, 0);
  assert.equal(plan.weather.temperature_c, null);
});
test('missing Plan B becomes null without inventing alternatives', () => {
  const plan = adaptPlanResponse(input());
  assert.equal(plan.timeline[3].plan_b, null);
  assert.equal(plan.timeline[4].plan_b, null);
});
test('explicit Plan B is retained when backend provides it', () => {
  const raw = input();
  raw.timeline[3].plan_b = {title: 'Test alternative', reason: null, location_name: null, cost_display: null, source_url: 'https://example.org/alternative'};
  assert.deepEqual(adaptPlanResponse(raw).timeline[3].plan_b, raw.timeline[3].plan_b);
});
test('explicit null Plan B is retained', () => {
  const raw = input(); raw.timeline[3].plan_b = null;
  assert.equal(adaptPlanResponse(raw).timeline[3].plan_b, null);
});
test('unknown cost, location and accessibility remain null', () => {
  const raw = input(), step = raw.timeline[3];
  step.cost = {amount_pln: null, display: null};
  step.location.lat = null; step.location.lng = null;
  step.accessibility.elevator = null; step.is_indoor = null;
  const result = adaptPlanResponse(raw).timeline[3];
  assert.deepEqual(result.cost, step.cost);
  assert.deepEqual(result.location, step.location);
  assert.deepEqual(result.accessibility, step.accessibility);
  assert.equal(result.is_indoor, null);
});
test('source and descriptions keep their explicit demo markings', () => {
  const result = adaptPlanResponse(input()).timeline[3];
  assert.deepEqual(result.source, fixture.timeline[3].source);
  assert.equal(result.description, fixture.timeline[3].description);
});
test('empty timeline accepted', () => {
  const raw = input(); raw.timeline = []; raw.summary.activities_count = 0;
  assert.deepEqual(adaptPlanResponse(raw).timeline, []);
});
test('does not mutate the source object', () => {
  const raw = input(); adaptPlanResponse(raw); assert.deepEqual(raw, fixture);
});
for (const [label, change, path] of [
  ['invalid timeline', p => p.timeline = null, /timeline/],
  ['unsupported step type', p => p.timeline[0].type = 'unknown', /type/],
  ['impossible date', p => p.timeline[0].start_date_time = '31.02.2026 12:00', /start_date_time/],
  ['invalid time', p => p.timeline[0].end_date_time = '01.12.2026 24:00', /end_date_time/],
  ['missing date', p => delete p.timeline[0].start_date_time, /start_date_time/],
  ['string price', p => p.timeline[3].cost.amount_pln = '0', /amount_pln/],
  ['missing accessibility', p => delete p.timeline[3].accessibility, /accessibility/],
  ['invalid coordinates', p => p.timeline[3].location.lat = 120, /location.lat/],
  ['unsafe source URL', p => p.timeline[3].source.url = 'javascript:alert(1)', /source.url/],
  ['missing nullable field', p => delete p.weather.temperature_c, /temperature_c/],
]) {
  test(`rejects ${label}`, () => {
    const raw = input(); change(raw);
    assert.throws(() => adaptPlanResponse(raw), path);
  });
}
