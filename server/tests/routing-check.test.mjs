import test from 'node:test';
import assert from 'node:assert/strict';
import { assertFeedCoverage, assertLiveRoutes, dateFromArgs, runRoutingCheck } from '../scripts/check-routing.mjs';
const agencyResult = Response.json({data:{agencies:[{gtfsId:'ZTM'}], routes:[{gtfsId:'ZTM:8',mode:'TRAM'}]}});
const q = { from:{name:'A',address:null,lat:54.391,lng:18.6}, to:{name:'B',address:null,lat:54.35,lng:18.65},
 earliest_departure:'01.12.2026 10:00',arrive_by:'01.12.2026 13:00',accessibility_needs:{avoid_stairs:false,avoid_transfers:false,stroller_friendly:false,induction_loop:false} };
const ok = { modes:[{mode:'walk',status:'ok',codes:[]},{mode:'transit',status:'ok',codes:[]}],options:[{mode_group:'walk',steps:[],duration_minutes:15},{mode_group:'transit',steps:[{mode:'tram',line:'8'}],duration_minutes:20}],warnings:[] };
test('live checker: only agencies and GraphQL are not enough, zero routes is an error', async()=>{
 assert.throws(()=>assertLiveRoutes({modes:[{mode:'walk',status:'no_route',codes:[]},{mode:'transit',status:'no_route',codes:[]}],options:[],warnings:[]}),/No walk route/);
 assert.throws(()=>assertLiveRoutes({modes:[{mode:'walk',status:'ok',codes:[]},{mode:'transit',status:'no_route',codes:['NO_TRANSIT_CONNECTION']}],options:[{mode_group:'walk'}],warnings:[]}),/No transit route/);
 assert.equal(assertLiveRoutes(ok), true);
 assert.throws(()=>assertLiveRoutes({...ok,options:[ok.options[0],{mode_group:'transit',steps:[{mode:'bus'}]}]}),/No confirmed TRAM/);
});
test('live checker: declared GTFS service date range is checked',()=>{
 assert.throws(()=>assertFeedCoverage('2026-12-01',{service_start:'20261101',service_end:'20261130'}),/does not cover/);
 assertFeedCoverage('2026-12-01',{service_start:'20261201',service_end:'20261231'});
});
test('live checker: --date input is strict',()=>{
 assert.equal(dateFromArgs(['--date','2026-12-01']),'2026-12-01');
 assert.equal(dateFromArgs(['--date=2026-12-01']),'2026-12-01');
 assert.throws(()=>dateFromArgs(['--date','2026-02-31']), /Invalid/);
 assert.throws(()=>dateFromArgs(['--date']),/Use --date/);
});
test('live checker: a valid synthetic GraphQL and itinerary response succeeds',async()=>{
 let calls=0;
 const result=await runRoutingCheck({date:'2026-12-01',metadata:{service_start:'20261201',service_end:'20261231'},input:q,
 fetchImpl:async()=>{calls++;return agencyResult.clone();},provider:async()=>ok,log:()=>{}});
 assert.equal(calls,1);assert.equal(result,ok);
});
test('live checker: imported agency without routes cannot be green',async()=>{
 await assert.rejects(runRoutingCheck({date:'2026-12-01',input:q,
 fetchImpl:async()=>Response.json({data:{agencies:[{gtfsId:'ZTM'}],routes:[]}}),provider:async()=>ok,log:()=>{}}), /no imported agencies\/routes/);
});
