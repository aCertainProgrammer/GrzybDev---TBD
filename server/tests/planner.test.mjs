import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildPlan, readEvents, createWalkingProvider } from '../dist/index.js';

const sourceRequest = JSON.parse(readFileSync(new URL('../examples/request.json', import.meta.url), 'utf8'));
const sourceEvent = JSON.parse(readFileSync(new URL('./fixtures/source-event.json', import.meta.url), 'utf8'));
const req = (changes = {}) => ({ user_context: { ...structuredClone(sourceRequest.user_context), ...changes } });
// Synthetic data for algorithm tests only; never included in the demo data set.
function event(title, start, end, extra = {}) {
  return { ...structuredClone(sourceEvent), title,
    start_date_time: `01.12.2026 ${start}`, end_date_time: `01.12.2026 ${end}`,
    location: { ...sourceEvent.location, lat: sourceRequest.user_context.start_location.lat, lng: sourceRequest.user_context.start_location.lng },
    source: { name: 'TEST', url: `https://example.invalid/${encodeURIComponent(title)}` }, ...extra };
}
const activities = plan => plan.timeline.filter(x => x.type === 'activity');
const needs = changes => ({ ...sourceRequest.user_context.accessibility_needs, ...changes });
const price = amount_pln => ({ amount_pln, display: amount_pln === null ? 'brak danych' : `${amount_pln} zl` });
const mins = value => { const [date, time] = value.split(' '); const [d,m,y] = date.split('.'); const [h,min] = time.split(':'); return Date.UTC(+y,+m-1,+d,+h,+min)/60000; };
function assertTimeline(plan) {
  for (let i=0; i<plan.timeline.length; i++) {
    const item = plan.timeline[i];
    assert.ok(mins(item.end_date_time)>mins(item.start_date_time));
    if (i) assert.equal(item.start_date_time, plan.timeline[i-1].end_date_time);
  }
}

test('matches the supplied example and maintains API shape', () => {
  const p = buildPlan(sourceRequest,[sourceEvent]);
  assert.equal(p.summary.activities_count,1);
  assert.equal(p.summary.estimated_cost_pln,0);
  assert.equal(p.summary.total_duration_minutes,102);
  assert.equal(activities(p)[0].source.url,sourceEvent.source.url);
  assert.equal(activities(p)[0].location.distance_from_start_km,0.3);
  assert.equal('tags' in activities(p)[0],false);
  assert.equal(p.weather.temperature_c,null);
  assert.equal(p.timeline.find(x=>x.type==='transit').is_estimate,true);
  assertTimeline(p);
});
test('total budget, not budget per activity; alternatives beat greedy expensive choice', () => {
  const events=[event('Drogi','12:30','13:30',{cost:price(50)}),event('Tani','12:30','13:30',{cost:price(15)}),event('Koncert','14:00','15:00',{category:'muzyka',cost:price(35)})];
  const p=buildPlan(sourceRequest,events);
  assert.deepEqual(activities(p).map(x=>x.title),['Tani','Koncert']);
  assert.equal(p.summary.estimated_cost_pln,50);
  assertTimeline(p);
});
test('zero budget allows an unpriced activity and excludes a known positive price',()=>{
  const p=buildPlan(req({budget_pln:0}),[event('Nieznane','12:30','13:00',{cost:price(null)}),event('Platne','13:30','14:00',{cost:price(1)}),event('Darmowe','15:00','16:00')]);
  assert.deepEqual(activities(p).map(x=>x.title),['Nieznane','Darmowe']);
  assert.equal(p.summary.has_unknown_prices,true);
});
test('unknown price is shown by default, with a strict opt-out',()=>{
  const e=event('Nieznane','12:30','13:00',{cost:price(null)});
  assert.equal(buildPlan(sourceRequest,[e],{allowUnknownPrices:false}).summary.activities_count,0);
  const p=buildPlan(sourceRequest,[e]);
  assert.equal(p.summary.has_unknown_prices,true);
  assert.equal(p.summary.estimated_cost_pln,0);
  assert.deepEqual(activities(p)[0].cost,{amount_pln:null,display:'Cena nieznana'});
});
test('category or tag matching is normalized; unrelated events are excluded',()=>{
  const es=[event('Pasuje','12:30','13:00',{category:'kultura',tags:['MUZYKA']}),event('Nie pasuje','13:30','14:00',{category:'historia',tags:[]})];
  assert.deepEqual(activities(buildPlan(req({tags:[' Muzyka ']}),es)).map(x=>x.title),['Pasuje']);
  assert.equal(buildPlan(req({tags:[]}),es).summary.activities_count,2);
});
test('accessibility rejects false or unknown required venue attributes',()=>{
  const a=sourceEvent.accessibility;
  const es=[event('OK','12:30','13:00',{accessibility:{...a,step_free_access:true,induction_loop:true}}),event('Unknown','13:30','14:00',{accessibility:{...a,step_free_access:null,induction_loop:true}}),event('No loop','14:30','15:00',{accessibility:{...a,step_free_access:true,induction_loop:false}})];
  assert.deepEqual(activities(buildPlan(req({accessibility_needs:needs({avoid_stairs:true,induction_loop:true})}),es)).map(x=>x.title),['OK']);
  assert.equal(buildPlan(req({accessibility_needs:needs({stroller_friendly:true})}),[es[1]]).summary.activities_count,0);
});
test('strict route accessibility does not treat an unverified walking route as confirmed',()=>{
  const r=req({accessibility_needs:needs({avoid_stairs:true})});
  assert.equal(buildPlan(r,[sourceEvent],{requireVerifiedAccessibleRoutes:true}).summary.activities_count,0);
  assert.equal(buildPlan(r,[sourceEvent]).timeline.find(x=>x.type==='transit').step_free_access,null);
});
test('overlap, wrong day, missing times, and activities outside the window',()=>{
  const p=buildPlan(sourceRequest,[event('A','12:30','14:30'),event('B','13:00','15:00'),event('Outside','19:00','20:30'),event('Other day','15:00','16:00',{start_date_time:'02.12.2026 15:00',end_date_time:'02.12.2026 16:00'}),event('Bad','17:00','18:00',{end_date_time:null})]);
  assert.equal(p.summary.activities_count,1);
  assertTimeline(p);
});
test('a short gap does not allow impossible travel',()=>{
  const a=event('A','12:30','13:00');
  const b=event('B','13:01','14:00',{location:{...sourceEvent.location,lat:54.4000,lng:18.6200}});
  assert.equal(buildPlan(sourceRequest,[a,b]).summary.activities_count,1);
});
test('no invented coordinates, links, or invalid dates',()=>{
  const es=[event('No coords','12:30','13:00',{location:{...sourceEvent.location,lat:null,lng:null}}),event('No source','13:00','14:00',{source:{name:'x',url:null}}),event('Bad date','14:00','15:00',{start_date_time:'31.11.2026 14:00'})];
  const p=buildPlan(sourceRequest,es);
  assert.deepEqual(activities(p).map(x=>x.title),['No coords']);
  assert.equal(activities(p)[0].location.distance_from_start_km,null);
  assert.equal(p.timeline.some(x=>x.type==='transit'),false);
  assert.match(p.timeline[0].note,/Dojazd do sprawdzenia/);
  assertTimeline(p);
});
test('indoor_only is strict; weather is metadata only',()=>{
  const es=[event('Outdoor','12:30','13:00',{is_indoor:false}),event('Indoor','13:30','14:00',{is_indoor:true}),event('Unknown','14:30','15:00',{is_indoor:null})];
  assert.deepEqual(activities(buildPlan(req({indoor_only:true}),es)).map(x=>x.title),['Indoor']);
  const weather={condition:'rain',temperature_c:4,description:'Deszcz',indoor_recommended:true};
  const p=buildPlan(sourceRequest,es,{weather});
  assert.equal(p.summary.activities_count,3);
  assert.deepEqual(p.weather,weather);
});
test('custom transport respects fares, transfer restriction, and time',()=>{
  const e=event('B','12:30','13:00',{cost:price(45)});
  const walk=createWalkingProvider();
  const travelProvider=q=>({...walk(q),mode:'tram',line:'TEST',transfers:1,cost_pln:6,is_estimate:false,start_date_time:'01.12.2026 12:15',end_date_time:'01.12.2026 12:30',duration_minutes:15});
  assert.equal(buildPlan(sourceRequest,[e],{travelProvider}).summary.activities_count,0);
  const cheaper=q=>({...travelProvider(q),cost_pln:4,start_date_time:'01.12.2026 12:15',end_date_time:'01.12.2026 12:30',duration_minutes:15});
  assert.equal(buildPlan(sourceRequest,[e],{travelProvider:cheaper}).summary.estimated_cost_pln,49);
  assert.equal(buildPlan(req({accessibility_needs:needs({avoid_transfers:true})}),[e],{travelProvider:cheaper}).summary.activities_count,0);
  const tooLate=q=>({...cheaper(q),end_date_time:'01.12.2026 12:31',duration_minutes:16});
  assert.equal(buildPlan(sourceRequest,[e],{travelProvider:tooLate}).summary.activities_count,0);
});
test('location preference for equal activities; stable hash across event ordering',()=>{
  const es=[event('Near','12:30','13:30'),event('Far','12:30','13:30',{location:{...sourceEvent.location,lat:54.399,lng:18.615}})];
  const p=buildPlan(sourceRequest,es);
  assert.equal(activities(p)[0].title,'Near');
  assert.deepEqual(p,buildPlan(sourceRequest,[...es].reverse()));
});
test('money uses grosze and invalid window throws',()=>{
  const p=buildPlan(req({budget_pln:0.3}),[event('A','12:30','13:00',{cost:price(0.1)}),event('B','13:00','14:00',{cost:price(0.2)})]);
  assert.equal(p.summary.estimated_cost_pln,0.3);
  assert.equal(p.summary.activities_count,2);
  assert.throws(()=>buildPlan(req({time_window:{start:'20:00',end:'12:00'}}),[]),RangeError);
});
test('accepts array or envelope',()=>{
  assert.deepEqual(readEvents({Events:[sourceEvent]}),[sourceEvent]);
  assert.deepEqual(readEvents({events:[sourceEvent]}),[sourceEvent]);
  assert.deepEqual(readEvents(sourceEvent),[sourceEvent]);
});

test('unlabelled titles match a whole interest, and an unrelated activity never fills a gap', () => {
  const events = [
    event('Warsztaty ceramiczne', '12:30', '13:00', {category:null, tags:[]}),
    event('Antywarsztaty', '13:30', '14:00', {category:null, tags:[]}),
    event('Wystawa', '15:00', '16:00', {category:'sztuka', tags:[]}),
  ];
  assert.deepEqual(activities(buildPlan(req({tags:['warsztaty']}),events)).map(x=>x.title), ['Warsztaty ceramiczne']);
  assert.deepEqual(buildPlan(req({tags:['kino']}),events).timeline, []);
});

test('known price and coordinates take priority, even before shortlisting and when deduplicating', () => {
  const complete = event('Zajęcia', '12:30', '13:30');
  const incomplete = {...complete, cost:{}, location:{...complete.location,lat:null}};
  const other = event('A', '12:30', '13:30', {cost:{}});
  for (const feed of [[incomplete,other,complete],[complete,incomplete,other]]) {
    const plan = buildPlan(sourceRequest,feed,{maxCandidateEvents:1});
    assert.equal(activities(plan)[0].title,complete.title);
    assert.deepEqual(activities(plan)[0].cost,complete.cost);
    assert.equal(activities(plan)[0].location.lat,complete.location.lat);
  }
});

test('flexible exhibition slots keep a single visit within the requested window', () => {
  const exhibit = event('Wystawa ilustracji','10:00','18:00',{category:'wystawa'});
  const p = buildPlan(req({tags:['wystawa']}),[exhibit]);
  assert.equal(activities(p).length,1);
  assert.equal(p.summary.total_duration_minutes,60);
  assert.equal(activities(p)[0].start_date_time,'01.12.2026 12:00');
});
