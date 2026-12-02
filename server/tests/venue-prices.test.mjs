import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan } from '../dist/index.js';
import { event, request, origin, activities } from './transport-fixtures.mjs';

const helios = 'https://helios.pl/gdansk/kino-helios-metropolia/repertuar';
const escape = 'https://escapetime.pl/cennik';

function plan(title, sourceUrl, options = {}, extra = {}) {
  const {date = '2026-12-03'} = options;
  const displayDate = date.split('-').reverse().join('.');
  const e = event(title, '13:00', '14:00', {category:'rozrywka', tags:[], location:{...origin},
    start_date_time:displayDate+' 13:00', end_date_time:displayDate+' 14:00',
    source:{url:sourceUrl}, cost:null, ...extra});
  return buildPlan(request({date, tags:[], budget_pln:1000, ...options}),[e]);
}
const price = (...args) => activities(plan(...args))[0]?.cost.amount_pln;

test('Helios: five advance tiers, SuperWtorek, online and glasses apply per ticket', () => {
  for (const [i, expected] of [33.9,31.9,29.9,26.9,22.9].entries()) {
    assert.equal(price('Film',helios,{date:'2026-12-10',booking_date:`2026-12-${String(10-i).padStart(2,'0')}`}),expected);
  }
  assert.equal(price('Film 3D',helios,{date:'2026-12-01',group_size:2,booking_online:true}),50.6);
  assert.equal(price('Film 3D',helios,{date:'2026-12-01',own_3d_glasses:true}),19.9);
  assert.equal(price('Kino Konesera',helios,{date:'2026-12-01'}),33.9);
  assert.equal(price('Mini Maraton',helios,{booking_date:'2026-11-15'}),29.9);
  assert.equal(price('Salon Kultury',helios,{salon_kultury_card:true}),19.9);
  assert.equal(price('Opera livestream',helios),89.9);
  assert.equal(price('Film',helios,{budget_pln:33.89}),undefined);
});

test('Venue pricing preserves an explicit source price and distinguishes branches and unknown variants', () => {
  assert.equal(price('Film',helios,{}, {cost:{amount_pln:0,display:'Wstęp wolny'}}),0);
  assert.equal(price('Film',helios.replace('metropolia','forum')),null);
  assert.equal(price('Helios Sport',helios),null);
  assert.equal(price('Pachnidło','https://example.invalid/'),null);
  assert.equal(price('Nowy pokój',escape),null);
});

test('Escape Time: weekday and weekend group rates for all rooms and surcharge for a sixth player', () => {
  for (const room of ['Upiorny Dwór','Steampunk','Legenda Siedmiu Pierścieni','Kryształ Przeklętych','Expecto Patronum','Sectum Sempra']) {
    assert.equal(price(room,escape),320);
    assert.equal(price(room,escape,{date:'2026-12-04',group_size:6}),390);
  }
  assert.equal(price('Elfie Psoty',escape),200);
  assert.equal(price('Elfie Psoty',escape,{date:'2026-12-06'}),250);
  assert.equal(price('Pachnidło',escape),250);
  assert.equal(price('Pachnidło',escape,{date:'2026-12-05'}),270);
  for (const size of [2,3,4,5,6]) {
    const increment = size===6 ? 100 : (size-2)*20;
    assert.equal(price('Ale Cyrk',escape,{group_size:size}),160+increment);
    assert.equal(price('Sala Przesłuchań',escape,{group_size:size}),140+increment);
  }
  const unknown=plan('Sala Przesłuchań',escape);
  assert.equal(unknown.summary.has_unknown_prices,true);
  assert.match(activities(unknown)[0].cost.display,/2 os. – 140 zł/);
  assert.equal(price('Sala Przesłuchań',escape,{budget_pln:139}),undefined);
});

test('Invalid optional pricing inputs are rejected', () => {
  for (const options of [{group_size:0},{booking_date:'2026-02-31'},{booking_date:'2027-01-01'},{booking_online:'true'}]) {
    assert.throws(()=>plan('Film',helios,options));
  }
});
