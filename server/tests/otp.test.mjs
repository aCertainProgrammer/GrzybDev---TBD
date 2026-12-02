import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOtpTravelProvider, decodePolyline, getTransportOptions } from '../dist/index.js';
import { warsawInstant, parseInstant, assertNoClockChange } from '../dist/zone.js';
import { q, needs, mockFetch, response, itinerary, rawLeg } from './transport-fixtures.mjs';

test('OTP: requests WALK, CAR and transit separately with arrival deadline and new GraphQL API', async () => {
  const mock = mockFetch(); const p = createOtpTravelProvider(mock); const result = await p(q());
  assert.equal(mock.calls.length, 3); assert.equal(result.options.length, 3);
  for (const c of mock.calls) {
    assert.match(c.query, /planConnection\(/); assert.ok(!c.query.includes('plan('));
    assert.equal(c.variables.dateTime.latestArrival, '2026-12-01T14:27:00.000Z');
    assert.deepEqual(c.variables.origin.location.coordinate, { latitude: 54.3912, longitude: 18.6041 });
  }
  assert.deepEqual(result.options.map(x => x.mode_group), ['car','transit','walk']);
});
test('OTP: retains tram number, direction, stops, real route IDs, geometry and waiting', async () => {
  const result = await createOtpTravelProvider(mockFetch())(q()); const route = result.options.find(x => x.mode_group === 'transit');
  assert.equal(route.line, 'TEST-8'); assert.equal(route.duration_minutes, 30); assert.equal(route.walking_minutes, 10);
  assert.deepEqual(route.steps.map(x=>x.mode), ['walk','wait','tram','walk']);
  assert.equal(route.steps[1].duration_seconds, 300);
  const tram = route.steps[2]; assert.equal(tram.direction,'TEST direction'); assert.equal(tram.from.stop_id,'TEST:A');
  assert.equal(tram.trip_id,'TEST:trip'); assert.equal(tram.agency_id,'TEST:agency'); assert.equal(tram.geometry.type,'LineString');
  assert.equal(route.cost_pln,null); assert.equal(route.step_free_access,null); assert.equal(route.realtime,false);
});
test('OTP: supports ISO offset timestamps without seconds (real GraphQL scalar format)', async () => {
  const raw = itinerary('walk'); raw.legs[0].start.scheduledTime='2026-12-01T14:30+01:00'; raw.legs[0].end.scheduledTime='2026-12-01T15:20+01:00';
  const p=createOtpTravelProvider(mockFetch(()=>response([raw])));
  assert.equal((await p(q({transport_preferences:{modes:['walk']}}))).options[0].duration_minutes,50);
  assert.equal(parseInstant('2026-12-01T15:20'),null);
});
test('OTP: rounds seconds outward so no sub-minute overlap is hidden', async () => {
  const p=createOtpTravelProvider(mockFetch(()=>response([itinerary('walk',{legs:[rawLeg('WALK','14:50:30','15:20:30')]})])));
  const r=(await p(q({transport_preferences:{modes:['walk']}}))).options[0];
  assert.equal(r.start_date_time,'01.12.2026 14:50'); assert.equal(r.end_date_time,'01.12.2026 15:21'); assert.equal(r.duration_minutes,31); assert.equal(r.duration_seconds,1800);
});
test('OTP: filters itineraries before earliest departure and after arrival deadline', async () => {
  const p=createOtpTravelProvider(mockFetch(()=>response([itinerary('walk',{legs:[rawLeg('WALK','13:50','14:30')]}),itinerary('walk',{legs:[rawLeg('WALK','15:00','15:28')]})])));
  const r=await p(q({transport_preferences:{modes:['walk']}})); assert.equal(r.options.length,0); assert.equal(r.modes[0].status,'no_route');
});
test('OTP: real-time estimate takes precedence over scheduled time', async () => {
  const raw=itinerary('transit'); raw.legs[1].start.estimated={time:'2026-12-01T15:01:00+01:00'};
  const r=(await createOtpTravelProvider(mockFetch(()=>response([raw])))(q({transport_preferences:{modes:['transit']}}))).options[0];
  assert.equal(r.realtime,true); assert.equal(r.steps[1].duration_seconds,360); assert.equal(r.steps[2].duration_seconds,840);
});
test('OTP: uses authoritative transfer count for stay-seated/interlined services', async () => {
  const raw=itinerary('transit',{legs:[rawLeg('TRAM','15:00','15:10'),rawLeg('TRAM','15:10','15:20',{interlineWithPreviousLeg:true})],numberOfTransfers:0});
  const r=(await createOtpTravelProvider(mockFetch(()=>response([raw])))(q({transport_preferences:{modes:['transit']}}))).options[0];
  assert.equal(r.transfers,0); assert.equal(r.steps[1].stay_on_vehicle,true);
});
test('OTP: unknown fare stays null, declared valid pass covers only explicitly named agencies', async () => {
  const p=createOtpTravelProvider(mockFetch());
  const covered=await p(q({transport_preferences:{modes:['transit'],transit_pass_agency_ids:['TEST:agency']}}));
  assert.equal(covered.options[0].cost_pln,0); assert.equal(covered.options[0].cost_basis,'existing_pass');
  assert.equal((await p(q({transport_preferences:{modes:['transit'],transit_pass_agency_ids:['OTHER']}}))).options[0].cost_pln,null);
});
test('OTP: injectable fare resolver and estimated costs are explicit', async () => {
  const p=createOtpTravelProvider({...mockFetch(), fareResolver:async()=>({amount_pln:3.25,is_estimate:true})});
  const r=(await p(q())).options;
  assert.equal(r.find(x=>x.mode_group==='walk').cost_pln,0);
  assert.equal(r.find(x=>x.mode_group==='car').cost_pln,0);
  assert.equal(r.find(x=>x.mode_group==='transit').cost_pln,3.25);
  assert.equal(r.find(x=>x.mode_group==='car').cost_is_estimate,false);
  assert.equal(r.find(x=>x.mode_group==='transit').cost_is_estimate,true);
});
test('OTP: no API call for exactly colocated coordinates; missing coordinates are not invented', async () => {
  const m=mockFetch(),p=createOtpTravelProvider(m),input=q(); input.to={...input.from};
  const same=await p(input); assert.equal(same.options[0].duration_minutes,0); assert.equal(m.calls.length,0);
  const missing=await p(q({to:{name:'Unknown',address:null,lat:null,lng:null}})); assert.equal(missing.options.length,0); assert.equal(m.calls.length,0);
  assert.equal(missing.modes[0].codes[0],'MISSING_OR_INVALID_COORDINATES');
});
test('OTP: concurrent deduplication, TTL cache, defensive cloning and eviction', async () => {
  let now=0; const m=mockFetch(),p=createOtpTravelProvider({...m,now:()=>now,cacheTtlMs:100,maxCacheEntries:1});
  const [a,b]=await Promise.all([p(q()),p(q())]); assert.equal(m.calls.length,3);
  a.options[0].steps[0].line='MUTATED'; assert.notEqual(b.options[0].steps[0].line,'MUTATED');
  assert.notEqual((await p(q())).options[0].steps[0].line,'MUTATED'); assert.equal(m.calls.length,3);
  now=101; await p(q()); assert.equal(m.calls.length,6);
  await p(q({arrive_by:'01.12.2026 15:28'})); await p(q()); assert.equal(m.calls.length,12);
  p.clearCache(); await p(q()); assert.equal(m.calls.length,15);
});
test('OTP: failures are separate from no-route and are never cached', async () => {
  const m=mockFetch(mode=>mode==='car'?new Response('error',{status:503}):response([],['NO_TRANSIT_CONNECTION']));
  const p=createOtpTravelProvider(m),r=await p(q());
  assert.equal(r.modes.find(x=>x.mode==='car').status,'error'); assert.equal(r.modes.find(x=>x.mode==='walk').status,'no_route');
  await p(q()); assert.equal(m.calls.length,6);
});
test('OTP: GraphQL errors and malformed data are surfaced, not silently empty', async () => {
  for (const body of [{errors:[{message:'Schema mismatch'}]}, {data:{planConnection:{edges:[{node:{legs:[]}}]}}}]) {
    const p=createOtpTravelProvider({fetch:async()=>new Response(JSON.stringify(body))});
    assert.equal((await p(q({transport_preferences:{modes:['walk']}}))).modes[0].status,'error');
  }
});
test('OTP: timeout aborts network request', async () => {
  let aborted=false;
  const p=createOtpTravelProvider({timeoutMs:10,fetch:(_u,init)=>new Promise((_resolve,reject)=>init.signal.addEventListener('abort',()=>{aborted=true;reject(new Error('aborted'));},{once:true}))});
  assert.equal((await p(q({transport_preferences:{modes:['walk']}}))).modes[0].status,'error'); assert.equal(aborted,true);
});
test('OTP: wheelchair preference never fabricates full-route accessibility', async () => {
  const m=mockFetch(),p=createOtpTravelProvider(m),input=q({accessibility_needs:{...needs,avoid_stairs:true},transport_preferences:{modes:['transit']},budget_pln:50,allow_unknown_prices:true});
  const r=await getTransportOptions(input,p); assert.equal(m.calls[0].variables.preferences.accessibility.wheelchair.enabled,true);
  assert.equal(r.options[0].step_free_access,null); assert.ok(r.options[0].rejection_reasons.includes('accessibility_unverified'));
  assert.equal((await getTransportOptions({...input,require_verified_accessible_routes:false},p)).options[0].selectable,true);
});
test('OTP: known barriers remain rejected even in permissive accessibility mode', async () => {
  const raw=itinerary('transit'); raw.legs[1].trip.wheelchairAccessible='NOT_POSSIBLE';
  const p=createOtpTravelProvider(mockFetch(()=>response([raw])));
  const r=await getTransportOptions(q({transport_preferences:{modes:['transit']},accessibility_needs:{...needs,avoid_stairs:true},budget_pln:50,allow_unknown_prices:true,require_verified_accessible_routes:false}),p);
  assert.equal(r.options[0].step_free_access,false); assert.ok(r.options[0].rejection_reasons.includes('route_has_barriers'));
});
test('OTP: standalone comparison flags unknown fares and omits unavailable cars', async () => {
  const r=await getTransportOptions(q({transport_preferences:{modes:['walk','transit','car'],car_available:false},budget_pln:50}),createOtpTravelProvider(mockFetch()));
  assert.equal(r.options.length,2); assert.equal(r.options.find(x=>x.mode_group==='walk').selectable,true);
  assert.equal(r.options.some(x=>x.mode_group==='car'),false);
  assert.ok(r.options.find(x=>x.mode_group==='transit').rejection_reasons.includes('unknown_price'));
});
test('OTP: tram-only, walking and transfer restrictions are explicit', async () => {
  const m=mockFetch(()=>response([itinerary('transit',{numberOfTransfers:1})]));
  const r=await getTransportOptions(q({transport_preferences:{modes:['transit'],transit_modes:['TRAM'],max_walk_minutes:5},accessibility_needs:{...needs,avoid_transfers:true},budget_pln:50,allow_unknown_prices:true}),createOtpTravelProvider(m));
  assert.deepEqual(m.calls[0].variables.modes.transit.transit,[{mode:'TRAM'}]);
  assert.ok(r.options[0].rejection_reasons.includes('too_many_transfers')); assert.ok(r.options[0].rejection_reasons.includes('too_much_walking'));
});
test('Timezone: Warsaw offset independent of host timezone, DST gaps/overlaps rejected', () => {
  assert.equal(new Date(warsawInstant('01.12.2026 12:00')).toISOString(),'2026-12-01T11:00:00.000Z');
  assert.equal(new Date(warsawInstant('01.07.2026 12:00')).toISOString(),'2026-07-01T10:00:00.000Z');
  assert.throws(()=>warsawInstant('29.03.2026 02:30'),RangeError); assert.throws(()=>warsawInstant('25.10.2026 02:30'),RangeError);
  assert.throws(()=>assertNoClockChange('29.03.2026 01:00','29.03.2026 04:00'),RangeError);
});
test('Geometry: decodes to GeoJSON lon/lat and rejects malformed geometry', () => {
  assert.deepEqual(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@'),[[-120.2,38.5],[-120.95,40.7],[-126.453,43.252]]);
  assert.throws(()=>decodePolyline('!'),RangeError);
});
test('OTP: validates invalid user input and provider configuration', async () => {
  const p=createOtpTravelProvider(mockFetch());
  await assert.rejects(p(q({transport_preferences:{modes:['plane']}})),TypeError);
  await assert.rejects(p(q({arrive_by:'01.12.2026 13:00'})),RangeError);
  assert.throws(()=>createOtpTravelProvider({timeoutMs:0}),RangeError);
});
