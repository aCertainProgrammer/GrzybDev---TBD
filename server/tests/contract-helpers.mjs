import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseEventTime } from '../dist/time.js';

// Expected field sets come from the user's README, not from the implementation.
export const contractExample = JSON.parse(readFileSync(new URL('./fixtures/source-response.json', import.meta.url), 'utf8'));
export const keys = (value, example) => assert.deepEqual(Object.keys(value).sort(), Object.keys(example).sort());
export function assertPlanContract(value) {
  keys(value, contractExample);
  keys(value.weather, contractExample.weather);
  keys(value.summary, contractExample.summary);
  assert.equal(typeof value.hash, 'string');
  assert.equal(typeof value.weather.description, 'string');
  assert.ok(value.weather.condition === null || typeof value.weather.condition === 'string');
  assert.ok(value.weather.temperature_c === null || Number.isFinite(value.weather.temperature_c));
  assert.ok(value.weather.indoor_recommended === null || typeof value.weather.indoor_recommended === 'boolean');
  assert.ok(Number.isFinite(value.summary.estimated_cost_pln) && value.summary.estimated_cost_pln >= 0);
  assert.equal(typeof value.summary.has_unknown_prices, 'boolean');
  assert.ok(Number.isSafeInteger(value.summary.activities_count) && value.summary.activities_count >= 0);
  assert.ok(Number.isSafeInteger(value.summary.total_duration_minutes) && value.summary.total_duration_minutes >= 0);
  let previous = null;
  for (const item of value.timeline) {
    const example = contractExample.timeline.find(e => e.type === item.type);
    assert.ok(example, `Unexpected type ${item.type}`);
    keys(item, example);
    const start = parseEventTime(item.start_date_time), end = parseEventTime(item.end_date_time);
    assert.notEqual(start, null); assert.notEqual(end, null); assert.ok(end >= start);
    if (previous !== null) assert.ok(start >= previous, 'timeline must not overlap');
    previous = end;
    if (item.type === 'activity') {
      for (const field of ['location','cost','accessibility','source']) keys(item[field], example[field]);
      assert.equal(typeof item.title,'string');
      assert.ok(item.cost.amount_pln === null || Number.isFinite(item.cost.amount_pln));
      assert.equal(typeof item.cost.display,'string');
      assert.equal(typeof item.source.url,'string');
      for (const flag of Object.values(item.accessibility)) assert.ok(flag === null || typeof flag === 'boolean');
    } else if (item.type === 'transit') {
      assert.equal(typeof item.mode,'string');
      for (const field of ['line','from_stop','to_stop']) assert.ok(item[field] === null || typeof item[field] === 'string');
      assert.ok(item.transfers === null || Number.isSafeInteger(item.transfers) && item.transfers >= 0);
      assert.equal(item.duration_minutes,end-start);
    } else assert.equal(typeof item.note,'string');
  }
  assert.equal(value.summary.activities_count,value.timeline.filter(x=>x.type==='activity').length);
}
