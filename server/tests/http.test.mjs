import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApiServer } from '../scripts/server.mjs';
import { q, event, request, routes, option, sourceRequest, mockFetch, response, itinerary, rawLeg } from './transport-fixtures.mjs';

import { assertPlanContract } from './contract-helpers.mjs';
import { createOtpTravelProvider } from '../dist/index.js';

async function run(t, provider=async q=>routes([option(q,'walk'),option(q,'transit',null,5)])) {
  const server=createApiServer({provider,events:[event('TEST A','12:30','13:00')]});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  const root=`http://127.0.0.1:${server.address().port}`;
  return { root, post: (path, body, origin='http://localhost:4200')=>fetch(root+path,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify(body)}) };
}
test('HTTP: returns both selectable and disabled route alternatives',async t=>{
  const {post}=await run(t);const res=await post('/api/transport/options',q({budget_pln:50}));
  assert.equal(res.status,200);assert.equal(res.headers.get('access-control-allow-origin'),'http://localhost:4200');
  const data=await res.json();assert.equal(data.options.length,2);assert.equal(data.options[1].selectable,false);
});
test('HTTP: plan endpoint preserves user-context request and reads event file by default',async t=>{
  const {post}=await run(t); const res=await post('/api/plan',request());const body=await res.json();
  assert.equal(res.status,200);assert.equal(body.summary.activities_count,1);assertPlanContract(body);assert.equal('transport_connections' in body,false);assert.equal('routing' in body,false);
});
test('HTTP: malformed input, unsupported settings and unknown routes are rejected',async t=>{
  const {root,post}=await run(t);assert.equal((await post('/api/plan',{})).status,400);
  assert.equal((await post('/api/plan',{...request(),planner_options:3})).status,400);
  assert.equal((await post('/api/plan',{...request(),planner_options:{allow_unknown_transport_prices:'yes'}})).status,400);
  assert.equal((await fetch(root+'/unknown')).status,404);
  assert.equal((await post('/api/transport/options',q({budget_pln:-1}))).status,400);
});
test('HTTP: free demo assets and original request examples are served locally',async t=>{
  const {root}=await run(t);
  for(const path of ['/','/demo.js','/demo.css','/example-request.json','/example-transport.json','/health']) {
    const res=await fetch(root+path);assert.equal(res.status,200);assert.ok((await res.text()).length>0);
  }
  assert.match((await fetch(root)).headers.get('content-security-policy'),/script-src 'self'/);
});
test('HTTP: unavailable OTP gives 503, not a fictional fallback itinerary',async t=>{
  const {post}=await run(t,async()=>({options:[],modes:[{mode:'transit',status:'error',codes:['PROVIDER_ERROR']}],warnings:['TEST failure']}));
  assert.equal((await post('/api/plan',request())).status,503);
  const r=await post('/api/transport/options',q({budget_pln:50}));assert.equal(r.status,503);assert.equal((await r.json()).status,'unavailable');
});
test('HTTP: untrusted web origins do not get CORS permissions',async t=>{
  const {post}=await run(t);const r=await post('/api/plan',request(),'https://example.invalid');assert.equal(r.headers.get('access-control-allow-origin'),null);
});

test('HTTP: the exact original request works without transport preferences',async t=>{
  const {post}=await run(t);const res=await post('/api/plan',sourceRequest);
  assert.equal(res.status,200);const plan=await res.json();assertPlanContract(plan);
  assert.equal(plan.summary.activities_count,1);
});
test('HTTP: original response contract is also used for empty plans',async t=>{
  const {post}=await run(t);const res=await post('/api/plan',{...request(),events:[]});
  assert.equal(res.status,200);const plan=await res.json();assertPlanContract(plan);
  assert.deepEqual(plan.timeline,[]);assert.equal(plan.summary.activities_count,0);
});
test('HTTP: OTP adapter details are mapped into explicit line rows on the actual endpoint',async t=>{
  const provider=createOtpTravelProvider(mockFetch(()=>response([itinerary('transit',{numberOfTransfers:1,legs:[
    rawLeg('WALK','14:50','14:55'),rawLeg('TRAM','15:00','15:08',{route:{shortName:'TEST-8'}}),
    rawLeg('BUS','15:10','15:18',{route:{shortName:'TEST-100'}}),rawLeg('WALK','15:18','15:20'),
  ]})])));
  const {post}=await run(t,provider);
  const res=await post('/api/plan',{
    ...request({transport_preferences:{modes:['transit']}}),
    events:[event('TEST MULTI','15:30','17:00')],
    planner_options:{allow_unknown_transport_prices:true},
  });
  assert.equal(res.status,200);const plan=await res.json();assertPlanContract(plan);
  assert.equal(plan.summary.has_unknown_prices,true);
  assert.deepEqual(plan.timeline.filter(x=>x.line).map(x=>x.line),['TEST-8','TEST-100']);
  assert.equal(plan.timeline.some(x=>'steps' in x),false);
  assert.equal('budget_confirmed' in plan.summary,false);
});
test('HTTP: detailed alternatives remain on their separate endpoint with steps intact',async t=>{
  const provider=createOtpTravelProvider(mockFetch());const {post}=await run(t,provider);
  const res=await post('/api/transport/options',q({budget_pln:50}));
  assert.equal(res.status,200);const data=await res.json();assert.equal(data.options.length,3);
  const route=data.options.find(x=>x.mode_group==='transit');
  assert.equal(route.steps.find(x=>x.mode==='tram').line,'TEST-8');
  assert.ok(route.steps.length>1);assert.equal('selectable' in route,true);
});

test('HTTP: an expired GTFS calendar fails explicitly for transit, but not for walk-only',async t=>{
  let calls = 0;
  const provider = async q => { calls++; return routes([option(q, 'walk')]); };
  const {createApiServer} = await import('../scripts/server.mjs');
  const server = createApiServer({provider,events:[event('TEST A','12:30','13:00')],
    gtfsCoverage:{service_start:'20261101',service_end:'20261130'}});
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  const root=`http://127.0.0.1:${server.address().port}`;
  const post=async(path,payload)=>fetch(root+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
  let response=await post('/api/plan',request());
  assert.equal(response.status,503); assert.equal((await response.json()).error,'GTFS_DATE_UNAVAILABLE');
  assert.equal(calls,0);
  response=await post('/api/transport/options',q({budget_pln:10}));
  assert.equal(response.status,503);assert.equal(calls,0);
  response=await post('/api/plan',request({transport_preferences:{modes:['walk']}}));
  assert.equal(response.status,200);assert.ok(calls>0);
});
