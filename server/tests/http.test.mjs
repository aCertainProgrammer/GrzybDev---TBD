import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createApiServer } from '../scripts/server.mjs';
import { q, event, request, routes, option, sourceRequest, mockFetch, response, itinerary, rawLeg } from './transport-fixtures.mjs';
import { assertPlanContract } from './contract-helpers.mjs';
import { createOtpTravelProvider } from '../dist/index.js';

const goodProvider = async query => routes([option(query, 'walk'), option(query, 'transit', null, 5)]);
async function run(t, { provider = goodProvider, events = [event('TEST A', '12:30', '13:00')], gtfsCoverage = null, geocoder } = {}) {
  const server = createApiServer({ provider, events, gtfsCoverage, geocoder });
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
  let res = await post('/api/plan', request({transport_preferences:{modes:['transit']}}));
  assert.equal(res.status, 503);
  assert.equal((await res.json()).error, 'GTFS_DATE_UNAVAILABLE');
  assert.equal(calls, 0);
  res = await post('/api/plan',sourceRequest);
  assert.equal(res.status,200);
  assert.equal((await res.json()).summary.activities_count,1);
  res = await post('/api/plan', request({transport_preferences:{modes:['walk']}}));
  assert.equal(res.status, 200);
  assert.ok(calls > 0);
  assertPlanContract(await res.json());
});

test('HTTP: matched activities survive missing prices and coordinates, with unverified journeys labelled', async t => {
  const events = [
    event('Pierwsze', '12:30', '13:00', {cost:null,location:{name:'Klub'}}),
    event('Drugie', '14:00', '15:00', {cost:{amount_pln:10}}),
    event('Inna kategoria', '16:00', '16:30', {category:'kino',tags:[]}),
  ];
  const provider = createOtpTravelProvider({fetch: () => assert.fail('No routable pair')});
  const {post} = await run(t,{events,provider});
  const payload = request({tags:['sport'],start_location:{query:'Gdańsk',lat:null,lng:null}});
  const res = await post('/api/plan',payload);
  assert.equal(res.status,200);
  const plan = await res.json();
  assertPlanContract(plan);
  const acts = plan.timeline.filter(x=>x.type==='activity');
  assert.deepEqual(acts.map(x=>x.title),['Pierwsze','Drugie']);
  assert.deepEqual(acts[0].cost,{amount_pln:null,display:'Cena nieznana'});
  assert.equal(acts[0].location.distance_from_start_km,null);
  assert.equal(plan.summary.estimated_cost_pln,10);
  assert.equal(plan.summary.has_unknown_prices,true);
  assert.equal(plan.timeline.filter(x=>x.note?.includes('Dojazd do sprawdzenia')).length,2);
  assert.equal(plan.timeline.some(x=>x.type==='transit'),false);
  payload.planner_options = {allow_unknown_transport_prices:false};
  assert.deepEqual((await (await post('/api/plan',payload)).json()).timeline,[]);
});

test('HTTP: venue tariffs apply before the budget filter and add up across activities', async t => {
  const events = [
    event('Film 3D','13:00','14:00',{cost:{},source:{url:'https://helios.pl/gdansk/kino-helios-metropolia/repertuar'}}),
    event('Pachnidło','15:00','16:00',{cost:null,source:{url:'https://escapetime.pl/'}}),
  ];
  const {post} = await run(t,{events});
  const body=request({group_size:2,booking_online:true,budget_pln:300.6});
  const result=await post('/api/plan',body);
  assert.equal(result.status,200);
  const plan=await result.json();
  assertPlanContract(plan);
  assert.deepEqual(plan.timeline.filter(x=>x.type==='activity').map(x=>x.cost.amount_pln),[50.6,250]);
  assert.equal(plan.summary.estimated_cost_pln,300.6);
  assert.equal(plan.summary.has_unknown_prices,false);
  body.user_context.budget_pln=50.59;
  assert.equal((await (await post('/api/plan',body)).json()).summary.activities_count,0);
});

const titles = p => p.timeline.filter(row => row.type === 'activity').map(row => row.title);
async function plan200(api, payload) {
  const res = await api.post('/api/plan',payload);
  const plan = await res.json();
  assert.equal(res.status,200,JSON.stringify(plan));
  assertPlanContract(plan);
  return plan;
}

test('HTTP: only one cinema and escape game; unreachable earlier showings remain alternatives', async t => {
  const show = (name,a,b,kind) => event(name,a,b,{category:kind,tags:[kind]});
  const events = [
    show('Film A','12:05','12:35','kino'), show('Film A','13:00','13:30','kino'),
    show('Film A','14:00','14:30','kino'), show('Film B','15:00','15:30','kino'),
    show('Pokój 1','16:00','16:30','escape room'), show('Pokój 2','17:00','17:30','escape room'),
    show('Koncert','18:00','19:00','muzyka'),
  ];
  const api = await run(t,{events,provider:async q=>routes([option(q,'walk',0,10)])});
  const plan = await plan200(api,request({tags:['kino','escape room']}));
  const acts = plan.timeline.filter(row=>row.type==='activity');
  assert.equal(acts.length,2);
  assert.deepEqual(acts.map(a=>a.category),['kino','escape room']);
  assert.ok(acts[0].start_date_time > '01.12.2026 12:05');
  const lateOnly = await run(t,{events:events.slice(0,3),provider:async q=>
    routes(q.arrive_by.endsWith('13:57') ? [option(q,'walk')] : [])});
  assert.equal((await plan200(lateOnly,request({tags:['kino']}))).timeline.at(-1).start_date_time,'01.12.2026 14:00');
});

test('HTTP: cross-source repeats, shared stable IDs and distinct activities in one building',async t=>{
  const venue = {name:'Kino Helios',address:'ul. Testowa 4, Gdańsk',lat:54.35,lng:18.65};
  const item = (name,a,b,cat,url,extras={})=>event(name,a,b,{category:cat,location:venue,tags:[],source:{url},...extras});
  const events=[
    item('Warsztat Fotografii','12:30','13:00','warsztaty','https://a.invalid/1'),
    item('WARSZTAT  fotografii!','13:15','13:45','kultura','https://b.invalid/2'),
    item('Koncert jazzowy','14:00','14:40','muzyka','https://b.invalid/3'),
    item('Gra miejska','15:30','16:00','gra','https://a.invalid/4',{activity_id:'game-12'}),
    item('Nowy tytuł gry','16:30','17:30','gra','https://b.invalid/5',{activity_id:'game-12'}),
  ];
  const plan=await plan200(await run(t,{events}),request({tags:[]}));
  assert.equal(titles(plan).length,3);
  assert.ok(titles(plan).includes('Koncert jazzowy'));
  assert.equal(titles(plan).filter(s=>s.toLowerCase().includes('warsztat')).length,1);
});

test('HTTP: geocoded start and repeated venue use exact addresses and share in-flight lookups across requests', async t=>{
  const calls=[],queries=[];
  const e=(name,a,b)=>event(name,a,b,{location:{address:'ul. Testowa 7A, 80-001 Gdańsk'}});
  const api=await run(t,{events:[e('A','13:00','13:30'),e('B','15:00','16:00')],geocoder:async a=>{
    calls.push(a); await new Promise(resolve=>setTimeout(resolve,12));
    return [{...a,lat:a.house==='7A'?54.36:54.35,lng:18.65}];
  },provider:async q=>{queries.push(q);return routes([option(q,'walk')]);}});
  const r=request({start_location:{query:'Gdańsk, Startowa 3',lat:null,lng:null}});
  const [first,second]=await Promise.all([plan200(api,r),plan200(api,r)]);
  assert.deepEqual(first,second);
  assert.deepEqual(calls.map(a=>a.house).sort(),['3','7A']);
  assert.ok(queries.some(q=>q.from.lat===54.35 && q.to.lat===54.36));
  const acts=first.timeline.filter(x=>x.type==='activity');
  assert.equal(acts.length,2); assert.ok(acts.every(x=>x.location.lat===54.36 && x.location.distance_from_start_km>0));
  await plan200(api,r); assert.equal(calls.length,2);
});

test('HTTP: local address on another day is reused without geocoding; valid source coordinates survive',async t=>{
  const address='Testowa 7, Gdańsk';
  const located={address,lat:54.37,lng:18.64};
  let calls=0;
  const events=[
    event('Archiwum','13:00','14:00',{start_date_time:'30.11.2026 13:00',end_date_time:'30.11.2026 14:00',location:located}),
    event('Brak GPS','13:00','14:00',{location:{address:'Gdańsk, ul. Testowa 7'}}),
    event('Własny punkt','15:00','15:30',{location:{...located,address:'Inna 1',lat:54.4}}),
  ];
  const api=await run(t,{events,geocoder:async()=>{calls++;return [];}});
  const plan=await plan200(api,request({start_location:{query:address,lat:null,lng:null}}));
  assert.equal(calls,0);
  const acts=plan.timeline.filter(x=>x.type==='activity');
  assert.deepEqual(acts.map(x=>x.location.lat),[54.37,54.4]);
  assert.equal(acts[0].location.distance_from_start_km,0);
});

test('HTTP: conflicting local points, wrong house/city, ambiguous hits and failed geocoding never invent a route',async t=>{
  const address='Testowa 12B, Gdańsk';
  for(const kind of ['local conflict','other city','wrong house','ambiguous','offline']){
    let calls=0;
    const geocoder=async a=>{
      calls++;
      if(kind==='offline') throw new Error('test outage');
      const hit={...a,lat:54.4,lng:18.6};
      if(kind==='ambiguous') return [hit,{...hit,lat:54.3}];
      return [{...hit,...(kind==='other city'?{city:'Sopot'}:{house:'12'})}];
    };
    const events=[event('A','13:00','14:00',{location:{address}})];
    if(kind==='local conflict') for(const lat of [54.3,54.4]){
      events.push(event('Hist','13:00','14:00',{category:'other',tags:[],location:{address,lat,lng:18.6}}));
    }
    const api=await run(t,{events,geocoder,provider:createOtpTravelProvider({fetch:()=>assert.fail('unresolved coordinates')})});
    const p=await plan200(api,request());
    assert.equal(calls,kind==='local conflict'?0:1);
    assert.deepEqual(titles(p),['A']); assert.equal(p.timeline.at(-1).location.lat,null);
    assert.ok(p.timeline.some(x=>x.note?.includes('Dojazd do sprawdzenia')));
    assert.equal(p.timeline.some(x=>x.type==='transit'),false);
  }
});

const singleTrip=(mode,legs)=>response([itinerary(mode,{legs,start:legs[0].start.scheduledTime,end:legs.at(-1).end.scheduledTime})]);
test('HTTP + OTP: exact frontend payload activates owned vehicles; explicit walking overrides defaults',async t=>{
  const modes=[];
  const adapter=createOtpTravelProvider({...mockFetch(mode=>{
    modes.push(mode);
    if(!['car','bicycle'].includes(mode))return response([]);
    return singleTrip(mode,[rawLeg(mode.toUpperCase(),'15:00','15:20',{transitLeg:false})]);
  }),fareResolver:async()=>({amount_pln:99,is_estimate:true})});
  const api=await run(t,{events:[event('Darmowe','15:30','16:00')],provider:adapter});
  const r=JSON.parse(readFileSync(new URL('../examples/request.mobility.json',import.meta.url)));
  let p=await plan200(api,r);
  assert.equal(p.timeline.find(x=>x.type==='transit').mode,'bicycle');
  assert.deepEqual([p.summary.estimated_cost_pln,p.summary.has_unknown_prices],[0,false]);
  assert.ok(modes.includes('bicycle')); assert.ok(!modes.includes('car'));
  r.user_context.car_available=true; r.user_context.has_bike_or_scooter=false;
  p=await plan200(api,r); assert.equal(p.timeline.find(x=>x.type==='transit').mode,'car');
  assert.deepEqual([p.summary.estimated_cost_pln,p.summary.has_unknown_prices],[0,false]);
  r.user_context.has_bike_or_scooter=true;r.user_context.transport_preferences={modes:['walk']};
  assert.deepEqual(titles(await plan200(api,r)),[]);
});

test('HTTP: parked personal vehicles can only leave from their last known position',async t=>{
  for (const mode of ['car','bicycle']){
    const events=['A','B'].map((name,i)=>event(name,i?'15:00':'13:00',i?'16:00':'14:00',
      {location:{name,lat:54.3+i/100,lng:18.7}}));
    const api=await run(t,{events,provider:async q=>{
      if(q.to.name==='A') return routes([option(q,'walk')]);
      return routes(q.from.name==='A'?[option(q,mode,9)]:[]);
    }});
    const p=await plan200(api,request({car_available:true,has_bike_or_scooter:true,
      transport_preferences:{modes:['walk',mode]}}));
    assert.deepEqual(titles(p),['A']);
  }
});

test('HTTP + OTP: monthly pass changes the selected transit fare and only covers eligible agencies',async t=>{
  const e=event('A','15:30','16:00');
  const tram=(a,b,id)=>rawLeg('TRAM',a,b,{agency:{gtfsId:id}});
  for(const mixed of [false,true]){
    const legs=[tram('14:50','15:00','ZTM:0')]; if(mixed) legs.push(tram('15:05','15:15','OTHER:0'));
    const api=await run(t,{events:[e],provider:createOtpTravelProvider(mockFetch(()=>singleTrip('transit',legs)))});
    const r=request({transport_preferences:{modes:['transit']},has_transit_pass:false});
    const off=await plan200(api,r);r.user_context.has_transit_pass=true;
    const on=await plan200(api,r);
    if(!mixed) {
      assert.equal(off.summary.estimated_cost_pln,4.8);assert.equal(on.summary.estimated_cost_pln,0);
      assert.equal(on.summary.has_unknown_prices,false);
    } else {
      assert.equal(on.summary.has_unknown_prices,true);
      r.user_context.transport_preferences.transit_pass_agency_ids=['OTHER:0'];
      const part=await plan200(api,r);
      assert.equal(part.summary.estimated_cost_pln,4.8);assert.equal(part.summary.has_unknown_prices,false);
    }
  }
});

test('HTTP + OTP: one failed mode yields a real walking plan; total outage and no route are distinct',async t=>{
  const adapter=createOtpTravelProvider(mockFetch(mode=>mode==='transit'?new Response('',{status:503}):
    singleTrip('walk',[rawLeg('WALK','15:00','15:20')])));
  const api=await run(t,{events:[event('A','15:30','16:30')],provider:adapter});
  assert.deepEqual((await plan200(api,sourceRequest)).timeline.filter(x=>x.type==='transit').map(x=>x.mode),['walk']);
  const only=request({transport_preferences:{modes:['transit']}});
  const failed=await api.post('/api/plan',only); assert.equal(failed.status,503);
  assert.equal((await failed.json()).error,'ROUTING_UNAVAILABLE');
  const none=await run(t,{provider:createOtpTravelProvider(mockFetch(()=>response([])))});
  assert.deepEqual((await plan200(none,only)).timeline,[]);
});

test('HTTP: shortlisting keeps a second interest among many overlapping films and retains all selected showtimes',async t=>{
  const events=Array.from({length:34},(_,i)=>event('Film '+i,'13:00','15:00',{category:'kino',tags:['kino']}));
  events.push(event('Koncert jazzowy','16:00','16:40',{category:'muzyka',tags:['muzyka']}));
  const p=await plan200(await run(t,{events}),request({tags:['muzyka','kino']}));
  assert.equal(titles(p).length,2);assert.ok(titles(p).includes('Koncert jazzowy'));
});

test('HTTP: both geocoder wire formats validate the returned address and interpret coordinates correctly',async t=>{
  const {gugikGeocoder,nominatimGeocoder}=await import('../dist/index.js');
  const events=[event('A','13:00','14:00',{location:{address:'Nowe Ogrody 8/12 80-803 Gdańsk'}})];
  for(const name of ['gugik','nominatim']){
    const calls=[];
    const fake=async url=>{
      calls.push(url);
      if(name==='gugik'){
        assert.equal(url.searchParams.get('srid'),'4326');
        assert.equal(url.searchParams.get('request'),'GetAddress');
        assert.match(url.searchParams.get('address'),/8\/12/);
        return Response.json({type:'address',results:{1:{city:'Gdańsk',street:'Nowe Ogrody',number:'8/12',x:'18.64',y:'54.35'}}});
      }
      assert.equal(url.searchParams.get('city'),'Gdańsk');
      assert.equal(url.searchParams.get('street'),'8/12 Nowe Ogrody');
      return Response.json([{address:{country_code:'pl',city:'Gdańsk',road:'Nowe Ogrody',house_number:'8/12'},lat:'54.35',lon:'18.64'}]);
    };
    const geocoder=name==='gugik'?gugikGeocoder(fake):nominatimGeocoder('https://geo.invalid/search',fake);
    const plan=await plan200(await run(t,{events,geocoder}),request());
    assert.equal(calls.length,1);const loc=plan.timeline.at(-1).location;
    assert.deepEqual([loc.lat,loc.lng],[54.35,18.64]); assert.ok(loc.distance_from_start_km>0);
  }
});

test('HTTP: ranking covers distinct interests, then favors verified journeys and shorter idle gaps',async t=>{
  const item=(title,a,b,tag,extra={})=>event(title,a,b,{category:tag,tags:[tag],...extra});
  const events=[
    item('Muzyka A','13:00','13:30','muzyka'),
    item('Muzyka B','14:00','14:30','muzyka'),
    item('Zajęcia w sali','14:00','14:30','sport'),
    item('Wieczorny sport','19:00','19:30','sport'),
    item('Bez lokalizacji','14:00','14:30','sport',{location:{}}),
  ];
  // Make both sporting time slots alternatives for one visit.
  for(const e of events.filter(e=>e.category==='sport')) e.activity_id='sports';
  const api=await run(t,{events,provider:async q=>routes(q.to.lat===null||q.from.lat===null?[]:[option(q,'walk')])});
  const p=await plan200(api,request({tags:['muzyka','sport']}));
  assert.ok(titles(p).includes('Muzyka A'));
  // An additional music activity plus the evening sport is also a valid diverse plan.
  assert.ok(titles(p).some(x=>x==='Zajęcia w sali'||x==='Wieczorny sport'));
  const two=await plan200(await run(t,{events:events.filter(e=>e.title!=='Muzyka B'),
    provider:async q=>routes(q.to.lat===null||q.from.lat===null?[]:[option(q,'walk')])}),request({tags:['muzyka','sport']}));
  assert.deepEqual(titles(two),['Muzyka A','Zajęcia w sali']);
});

test('HTTP + OTP: missing timetable reported by OTP also falls back without local GTFS metadata',async t=>{
  const adapter=createOtpTravelProvider(mockFetch(mode=>mode==='transit'?response([],['OUTSIDE_SERVICE_PERIOD']):
    singleTrip('walk',[rawLeg('WALK','15:00','15:20')])));
  const api=await run(t,{events:[event('A','15:30','16:00')],provider:adapter});
  assert.equal((await plan200(api,sourceRequest)).summary.activities_count,1);
  const res=await api.post('/api/plan',request({transport_preferences:{modes:['transit']}}));
  assert.equal(res.status,503); assert.equal((await res.json()).error,'GTFS_DATE_UNAVAILABLE');
});
