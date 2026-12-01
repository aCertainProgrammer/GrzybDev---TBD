import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlanAsync, getTransportOptions, RoutingUnavailableError } from '../dist/index.js';
import { event, request, option, routes, activities, needs } from './transport-fixtures.mjs';

const basic = event('TEST A', '12:30', '13:00');
const walking = async q => routes([option(q,'walk')]);
test('Async planner: maintains contract and exposes alternatives for start and every event pair', async () => {
  const b=event('TEST B','14:00','15:00',{location:{...basic.location,name:'TEST B',lat:54.36,lng:18.66}});
  const calls=[];
  const p=await buildPlanAsync(request(),[basic,b],{travelProvider:async q=>{calls.push(q);return routes([option(q,'walk'),option(q,'transit',null,5),option(q,'car',null,3)]);}});
  assert.equal(activities(p).length,2); assert.equal(p.transport_connections.length,2);
  assert.equal(p.transport_connections[0].from_activity_index,null); assert.equal(p.transport_connections[1].from_activity_index,0);
  assert.equal(p.transport_connections[1].to_activity_index,1); assert.equal(p.transport_connections[1].options.length,3);
  assert.equal(p.routing.queries,calls.length); assert.equal(p.summary.budget_confirmed,true);
  assert.ok(p.transport_connections[0].options.find(o=>o.mode_group==='walk').selectable);
  assert.ok(p.transport_connections[0].options.find(o=>o.mode_group==='transit').rejection_reasons.includes('unknown_price'));
  assert.equal(calls.find(x=>x.to.name===basic.location.name).arrive_by,'01.12.2026 12:27');
  for(let i=1;i<p.timeline.length;i++) assert.equal(p.timeline[i-1].end_date_time,p.timeline[i].start_date_time);
});
test('Async planner: unknown transport costs rejected by default, explicit opt-in marks budget unconfirmed', async () => {
  const provider=async q=>routes([option(q,'transit',null)]);
  assert.equal((await buildPlanAsync(request(),[basic],{travelProvider:provider})).summary.activities_count,0);
  const plan=await buildPlanAsync(request(),[basic],{travelProvider:provider,allowUnknownTransportPrices:true});
  assert.equal(plan.summary.activities_count,1); assert.equal(plan.summary.has_unknown_prices,true); assert.equal(plan.summary.budget_confirmed,false);
  assert.equal(plan.timeline.find(x=>x.type==='transit').cost_pln,null);
  assert.equal((await buildPlanAsync(request({budget_pln:0}),[basic],{travelProvider:provider,allowUnknownTransportPrices:true})).summary.activities_count,0);
});
test('Async planner: unknown-price opt-in is consistent when known costs already exhaust positive budget', async () => {
  const paid={...basic,cost:{amount_pln:50,display:'TEST 50'}};
  const plan=await buildPlanAsync(request(),[paid],{travelProvider:async q=>routes([option(q,'transit',null)]),allowUnknownTransportPrices:true});
  assert.equal(plan.summary.activities_count,1); assert.equal(plan.summary.budget_confirmed,false);
  assert.equal(plan.transport_connections[0].options[0].selectable,true);
});
test('Async planner: fare estimates are not reported as a guaranteed budget', async () => {
  const plan=await buildPlanAsync(request(),[basic],{travelProvider:async q=>routes([option(q,'transit',4,10,{cost_is_estimate:true})])});
  assert.equal(plan.summary.has_estimated_transport_costs,true); assert.equal(plan.summary.budget_confirmed,false);
});
test('Async planner: total activity plus transport costs, not independent per-leg budgets', async () => {
  const es=[event('TEST A','12:30','13:00',{cost:{amount_pln:4,display:'TEST'}}),event('TEST B','14:00','15:00',{cost:{amount_pln:4,display:'TEST'},location:{...basic.location,lat:54.36,lng:18.66}})];
  const plan=await buildPlanAsync(request({budget_pln:10}),es,{travelProvider:async q=>routes([option(q,'walk',0),option(q,'transit',6,5)])});
  assert.equal(plan.summary.activities_count,2); assert.equal(plan.summary.estimated_cost_pln,8);
  assert.equal(plan.transport_connections[0].options.find(x=>x.mode_group==='transit').rejection_reasons.includes('over_budget'),true);
});
test('Async planner: feasible transport timing participates in event selection', async () => {
  const es=[event('TEST A','12:30','13:00',{location:{...basic.location,name:'TEST A'}}),event('TEST B','13:10','14:00',{location:{...basic.location,name:'TEST B',lat:54.36,lng:18.66}})];
  const plan=await buildPlanAsync(request(),es,{travelProvider:async q=>routes([option(q,'walk',0,20),option(q,'transit',2,5)])});
  assert.equal(plan.summary.activities_count,2);
  assert.equal(plan.transport_connections[1].options.find(x=>x.id===plan.transport_connections[1].selected_option_id).mode_group,'transit');
});
test('Async planner: cannot drive a car left at an earlier location', async () => {
  const a=event('TEST A','12:30','13:00',{location:{...basic.location,name:'TEST A'}});
  const b=event('TEST B','14:00','15:00',{location:{...basic.location,name:'TEST B',lat:54.36,lng:18.66}});
  const provider=async q=>routes(q.to.name==='TEST A'?[option(q,'walk')]:q.from.name==='TEST A'?[option(q,'car')]:[]);
  const plan=await buildPlanAsync(request(),[a,b],{travelProvider:provider}); assert.equal(plan.summary.activities_count,1);
});
test('Async planner: preserves a more expensive car state when needed by a later event', async () => {
  const a=event('TEST A','12:30','13:00',{location:{...basic.location,name:'TEST A'}});
  const b=event('TEST B','14:00','15:00',{location:{...basic.location,name:'TEST B',lat:54.36,lng:18.66}});
  const provider=async q=>routes(q.to.name==='TEST A'?[option(q,'walk',0,5),option(q,'car',1,10)]:q.from.name==='TEST A'?[option(q,'car',1)]:[]);
  const plan=await buildPlanAsync(request(),[a,b],{travelProvider:provider}); assert.equal(plan.summary.activities_count,2);
  assert.deepEqual(plan.timeline.filter(x=>x.type==='transit').map(x=>x.mode_group),['car','car']);
});
test('Async planner: route accessibility is strict by default without changing old synchronous API', async () => {
  const r=request({accessibility_needs:{...needs,avoid_stairs:true}});
  assert.equal((await buildPlanAsync(r,[basic],{travelProvider:walking})).summary.activities_count,0);
  assert.equal((await buildPlanAsync(r,[basic],{travelProvider:walking,requireVerifiedAccessibleRoutes:false})).summary.activities_count,1);
});
test('Async planner: service failure is not presented as an empty event list', async () => {
  const provider=async q=>({...routes([option(q,'walk')]),modes:[{mode:'walk',status:'ok',codes:[]},{mode:'transit',status:'error',codes:['PROVIDER_ERROR']}],warnings:['TEST network failure']});
  await assert.rejects(buildPlanAsync(request(),[basic],{travelProvider:provider}),RoutingUnavailableError);
  const plan=await buildPlanAsync(request(),[basic],{travelProvider:provider,failOnRoutingError:false});
  assert.equal(plan.summary.activities_count,1); assert.ok(plan.routing.warnings.includes('TEST network failure'));
});
test('Async planner: bounded routing workload raises an error rather than silently discarding events', async () => {
  await assert.rejects(buildPlanAsync(request(),[basic,event('TEST B','14:00','15:00')],{travelProvider:walking,maxRoutingQueries:1}),RangeError);
});
test('Async planner: unsupported DST window rejected even when event list is empty', async () => {
  await assert.rejects(buildPlanAsync(request({date:'2026-03-29',time_window:{start:'01:00',end:'04:00'}}),[],{travelProvider:walking}),RangeError);
});
test('Transport service: distinguishes partial and complete provider failure', async () => {
  const input={from:{name:'A',address:null,lat:54.3,lng:18.6},to:{name:'B',address:null,lat:54.4,lng:18.7},earliest_departure:'01.12.2026 12:00',arrive_by:'01.12.2026 13:00',accessibility_needs:needs,budget_pln:10};
  const failure={options:[],modes:[{mode:'transit',status:'error',codes:['ERROR']}],warnings:[]};
  assert.equal((await getTransportOptions(input,async()=>failure)).status,'unavailable');
  assert.equal((await getTransportOptions(input,async()=>({...failure,modes:[...failure.modes,{mode:'walk',status:'no_route',codes:[]}]}))).status,'partial');
});

test('Async planner: 46 chronologically valid events no longer fail at 1000 queries', async () => {
  const fmt = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const many = Array.from({ length: 46 }, (_, i) => event(`TEST bulk ${i}`, fmt(12 * 60 + i * 10), fmt(12 * 60 + i * 10 + 6),
    { location: { ...basic.location, lat: 54.3912, lng: 18.6041 } }));
  const p = await buildPlanAsync(request(), many, {travelProvider: walking});
  assert.ok(activities(p).length > 0);
  assert.ok(activities(p).length <= 24);
  assert.ok(p.routing.queries < 1000);
});

test('Async planner: a 200-event feed is searched within a predictable routing budget', async () => {
  const fmt = minutes => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
  const many = Array.from({ length: 200 }, (_, i) => {
    const start = 12 * 60 + Math.floor(i / 4) * 9;
    return event(`TEST bulk ${i}`, fmt(start), fmt(start + 6),
      { location: { ...basic.location, lat: 54.3912, lng: 18.6041 } });
  });
  const p = await buildPlanAsync(request(), many, {travelProvider: walking});
  assert.ok(p.summary.activities_count > 0);
  assert.ok(p.routing.queries <= 24 * 3);
  assert.ok(p.routing.warnings.some(x => x.includes('24/200')));
});
