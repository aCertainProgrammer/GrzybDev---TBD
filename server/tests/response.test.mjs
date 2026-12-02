import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { buildPlan, createOtpTravelProvider, toPlanResponse } from '../dist/index.js';
import { parseEventTime } from '../dist/time.js';
import { sourceRequest, sourceEvent, mockFetch, response, itinerary, rawLeg, q, option } from './transport-fixtures.mjs';
import { assertPlanContract, contractExample, keys } from './contract-helpers.mjs';

const result = timeline => ({
  hash:'pln_test',weather:{condition:null,temperature_c:null,description:'brak danych',indoor_recommended:null},
  summary:{estimated_cost_pln:0,has_unknown_prices:false,activities_count:timeline.filter(x=>x.type==='activity').length,
    total_duration_minutes: timeline.length ? parseEventTime(timeline.at(-1).end_date_time)-parseEventTime(timeline[0].start_date_time) : 0,
    budget_confirmed:true,has_estimated_transport_costs:false},
  timeline,transport_connections:[],routing:{provider:'TEST',warnings:[],queries:0},
});
async function otpRoute(legs, transfers=0) {
  const provider=createOtpTravelProvider(mockFetch(()=>response([itinerary('transit',{legs,numberOfTransfers:transfers})])));
  const data=await provider(q({transport_preferences:{modes:['transit']}}));
  assert.equal(data.options.length,1);
  return data.options[0];
}

test('contract: sync plan has exactly the original README keys, including nested objects',()=>{
  const original=buildPlan(sourceRequest,[sourceEvent]);
  const mapped=toPlanResponse(original);
  assertPlanContract(mapped);
  assert.equal(mapped.summary.activities_count,1);
  assert.equal(mapped.summary.estimated_cost_pln,0);
  assert.equal(mapped.summary.total_duration_minutes,102);
  assert.deepEqual(mapped.weather,result([]).weather);
  assert.equal(mapped.hash,original.hash);
});
test('contract: whitelists remove unknown fields recursively without mutating internal data',()=>{
  const internal=buildPlan(sourceRequest,[sourceEvent]);
  internal.debug='INTERNAL'; internal.routing={provider:'TEST',warnings:['private'],queries:1};
  internal.summary.budget_confirmed=true; internal.weather.debug='INTERNAL';
  for(const item of internal.timeline) {
    item.debug='INTERNAL';
    if(item.type==='activity') {
      item.tags=['INTERNAL'];
      for(const field of ['location','cost','accessibility','source']) item[field].debug='INTERNAL';
    }
  }
  const before=structuredClone(internal);
  const mapped=toPlanResponse(internal);
  assertPlanContract(mapped); assert.deepEqual(internal,before);
  assert.ok(!JSON.stringify(mapped).includes('INTERNAL'));
  mapped.timeline.find(i=>i.type==='activity').location.name='Changed';
  mapped.summary.estimated_cost_pln=123;
  assert.deepEqual(internal,before);
});
test('contract: nulls, zero prices and false accessibility flags are preserved',()=>{
  const internal=buildPlan(sourceRequest,[sourceEvent]);
  const activity=internal.timeline.find(i=>i.type==='activity');
  activity.category=null;activity.description=null;activity.is_indoor=false;
  activity.location.lat=null;activity.location.lng=null;activity.location.distance_from_start_km=null;
  activity.accessibility.step_free_access=false;activity.accessibility.induction_loop=null;
  const mapped=toPlanResponse(internal);assertPlanContract(mapped);
  const a=mapped.timeline.find(i=>i.type==='activity');
  assert.equal(a.cost.amount_pln,0);assert.equal(a.is_indoor,false);
  assert.equal(a.accessibility.step_free_access,false);assert.equal(a.location.lat,null);
});
test('contract: empty plans keep all four top-level fields',()=>{
  const mapped=toPlanResponse(buildPlan(sourceRequest,[]));assertPlanContract(mapped);
  assert.deepEqual(mapped.timeline,[]);
  assert.equal(mapped.summary.total_duration_minutes,0);
});
test('contract: unknown activity costs remain unknown, not zero-price events',()=>{
  const e=structuredClone(sourceEvent);e.cost={amount_pln:null,display:'brak danych'};
  const mapped=toPlanResponse(buildPlan(sourceRequest,[e],{allowUnknownPrices:true}));
  assertPlanContract(mapped);assert.equal(mapped.summary.has_unknown_prices,true);
  assert.equal(mapped.timeline.find(i=>i.type==='activity').cost.amount_pln,null);
});
test('contract: supplied weather is projected, not overwritten with invented defaults',()=>{
  const weather={condition:'rain',temperature_c:4,description:'TEST supplied metadata',indoor_recommended:true,debug:'hidden'};
  const mapped=toPlanResponse(buildPlan(sourceRequest,[],{weather}));assertPlanContract(mapped);
  assert.deepEqual(mapped.weather,{condition:'rain',temperature_c:4,description:'TEST supplied metadata',indoor_recommended:true});
});
test('contract: real adapter shape is split into walk, wait, tram and walk',async()=>{
  const route=await otpRoute([rawLeg('WALK','14:50','14:55'),rawLeg('TRAM','15:00','15:15'),rawLeg('WALK','15:15','15:20')]);
  const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
  assert.deepEqual(mapped.timeline.map(x=>x.type==='break'?'wait':x.mode),['walk','wait','tram','walk']);
  const tram=mapped.timeline.find(x=>x.mode==='tram');
  assert.equal(tram.line,'TEST-8');assert.equal(tram.start_date_time,'01.12.2026 15:00');
  assert.equal(tram.end_date_time,'01.12.2026 15:15');assert.equal(tram.duration_minutes,15);
  assert.equal(tram.transfers,0);assert.equal(tram.from_stop,'TEST A');
});
test('contract: a transfer yields separate rows with each actual line, never generic mode transit',async()=>{
  const route=await otpRoute([
    rawLeg('WALK','14:50','14:55'),
    rawLeg('TRAM','15:00','15:08',{route:{shortName:'TEST-8'}}),
    rawLeg('BUS','15:10','15:18',{route:{shortName:'TEST-100'}}),
    rawLeg('WALK','15:18','15:20'),
  ],1);
  const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
  const rides=mapped.timeline.filter(x=>['tram','bus'].includes(x.mode));
  assert.deepEqual(rides.map(x=>[x.mode,x.line,x.transfers]),[['tram','TEST-8',0],['bus','TEST-100',0]]);
  assert.equal(route.transfers,1); assert.equal(route.mode,'transit');
});
test('contract: missing wait steps are represented as breaks, not fictional rides',async()=>{
  const route=await otpRoute([rawLeg('TRAM','15:00','15:08'),rawLeg('BUS','15:10','15:20')],1);
  route.steps=route.steps.filter(x=>x.mode!=='wait');
  const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
  assert.equal(mapped.timeline[1].type,'break');
  assert.equal(mapped.timeline[1].start_date_time,'01.12.2026 15:08');
  assert.equal(mapped.timeline[1].end_date_time,'01.12.2026 15:10');
});
test('contract: seconds share rounded boundaries without overlaps and preserve final arrival',async()=>{
  const route=await otpRoute([rawLeg('WALK','14:50:30','14:55:30'),rawLeg('TRAM','14:55:30','15:15:45'),rawLeg('WALK','15:15:45','15:20:10')]);
  const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
  assert.deepEqual(mapped.timeline.map(x=>[x.start_date_time,x.end_date_time]),[
    ['01.12.2026 14:50','01.12.2026 14:55'],['01.12.2026 14:55','01.12.2026 15:15'],['01.12.2026 15:15','01.12.2026 15:21'],
  ]);
  assert.equal(mapped.timeline.reduce((n,x)=>n+x.duration_minutes,0),31);
});
test('contract: sub-minute rides remain visible even when the minute format gives zero duration',async()=>{
  const route=await otpRoute([rawLeg('WALK','15:00:10','15:00:20'),rawLeg('TRAM','15:00:20','15:10:00')]);
  const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
  assert.equal(mapped.timeline.length,2);assert.equal(mapped.timeline[0].duration_minutes,0);
});
test('contract: malformed, overlapping or out-of-bounds steps fail rather than corrupt the timeline',async()=>{
  const route=await otpRoute([rawLeg('TRAM','15:00','15:10'),rawLeg('WALK','15:10','15:20')]);
  for(const change of [
    r=>r.steps[0].start_time='invalid',
    r=>r.steps[1].start_time='2026-12-01T15:09:00+01:00',
    r=>r.steps[1].end_time='2026-12-01T15:21:00+01:00',
    r=>r.steps[0].from=null,
    r=>r.steps='invalid',
    r=>r.steps=[null],
  ]) {
    const broken=structuredClone(route);change(broken);
    assert.throws(()=>toPlanResponse(result([broken])),/Invalid internal transport steps/);
  }
});
test('contract: missing route metadata is kept null',async()=>{
  const route=await otpRoute([rawLeg('TRAM','15:00','15:20',{route:null,from:{},to:{}})]);
  const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
  assert.equal(mapped.timeline[0].line,null);assert.equal(mapped.timeline[0].from_stop,null);
});
test('contract: local Warsaw times are also correct during summer',async()=>{
  const route=await otpRoute([rawLeg('TRAM','15:00','15:20')]);
  route.start_date_time='01.07.2026 15:00';route.end_date_time='01.07.2026 15:20';
  route.steps[0].start_time='2026-07-01T13:00:00Z';route.steps[0].end_time='2026-07-01T13:20:00Z';
  const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
  assert.equal(mapped.timeline[0].start_date_time,'01.07.2026 15:00');
});
test('contract: direct car and legacy trips keep only the original fields',()=>{
  for(const mode of ['walk','transit','car']) {
    const route=option(q(),mode);
    const mapped=toPlanResponse(result([route]));assertPlanContract(mapped);
    keys(mapped.timeline[0],contractExample.timeline.find(x=>x.type==='transit'));
    assert.equal(mapped.timeline[0].mode,route.mode);
  }
});
test('contract: schema prohibits extra fields at every object boundary and matches the README',()=>{
  const source=readFileSync(new URL('../docs/source-README.md',import.meta.url),'utf8');
  const block=/### Response[\s\S]*?```json\s*([\s\S]*?)\s*```/.exec(source)[1];
  // The uploaded example contains a trailing comma. No data are changed.
  assert.deepEqual(JSON.parse(block.replace(/,\s*([}\]])/g,'$1')),contractExample);
  const schema=JSON.parse(readFileSync(new URL('../schemas/plan-response.schema.json',import.meta.url),'utf8'));
  const pairs=[['weather',contractExample.weather],['summary',contractExample.summary],
    ...['activity','transit','break'].map(type=>[type,contractExample.timeline.find(x=>x.type===type)])];
  for(const name of ['location','cost','accessibility','source']) pairs.push([name,contractExample.timeline[0][name]]);
  assert.equal(schema.additionalProperties,false);keys(schema.properties,contractExample);
  assert.deepEqual([...schema.required].sort(),Object.keys(contractExample).sort());
  for(const [name,example] of pairs) {
    const definition=schema.$defs[name];assert.equal(definition.additionalProperties,false);
    keys(definition.properties,example);assert.deepEqual([...definition.required].sort(),Object.keys(example).sort());
  }
});
test('contract: CLI and committed offline response example use the same public DTO',()=>{
  const cli=JSON.parse(execFileSync(process.execPath,['scripts/plan.mjs'],{cwd:new URL('..',import.meta.url),encoding:'utf8'}));
  assertPlanContract(cli);
  const example=JSON.parse(readFileSync(new URL('../examples/response.json',import.meta.url),'utf8'));
  assert.deepEqual(cli,example);
});
