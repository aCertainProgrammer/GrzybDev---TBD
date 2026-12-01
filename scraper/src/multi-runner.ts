import { collectEscapetime, ESCAPETIME } from './escapetime/runner.js';
import { collectCinema } from './cinema/runner.js';
import { CINEMA } from './cinema/dom.js';
import { MAX_EVENTS_PER_URL, MAX_EVENT_PAGE_REQUESTS } from './limits.js';
import { collect } from './runner.js';
import { collectUniversity } from './university/runner.js';
import { collectPfb } from './pfb/runner.js';
import { PFB } from './pfb/dom.js';
import { UNIVERSITIES } from './university/dom.js';
import { BASE } from './listing.js';
import { deduplicate } from './parser.js';
import type { HtmlExtractor } from './dom.js';
import type { Transport } from './http.js';
import type { RunOptions, RunOutput } from './runner.js';

export type SourceId='jzg'|'ug'|'pg'|'pfb'|'kino'|'escapetime';
export const SOURCE_URLS={jzg:BASE,ug:UNIVERSITIES.ug.url,pg:UNIVERSITIES.pg.url,pfb:PFB.url,kino:CINEMA.url,escapetime:ESCAPETIME};
export type SourceReport=RunOutput['report']&{id:SourceId;status:'ok'|'partial'|'failed';fatal_error?:string};
export interface MultiRunOutput extends Omit<RunOutput,'report'>{report:RunOutput['report']&{sources:SourceReport[];sources_failed:number}}
export function parseSources(value:string):SourceId[]{
  const ids=[...new Set(value.split(',').map(s=>s.trim().toLowerCase()).map(s=>s==='jestemzgdanska'?'jzg':s))];
  if(!ids.length||ids.some(s=>!['jzg','ug','pg','pfb','kino','escapetime'].includes(s)))throw new Error('Invalid --sources: use jzg,ug,pg,pfb,kino,escapetime. GAK is not an enabled source.');
  return ids as SourceId[];
}
export async function collectSources(sources:SourceId[],options:RunOptions,extractor:HtmlExtractor,clientFor?:(id:SourceId)=>Transport):Promise<MultiRunOutput>{
  const outputs:RunOutput[]=[],reports:SourceReport[]=[];
  for(const id of sources){
    try{
      const opts={...options,onProgress:options.onProgress?(p:Parameters<NonNullable<RunOptions['onProgress']>>[0])=>options.onProgress!({...p,message:`[${id}] ${p.message}`}):undefined};
      const r=id==='jzg'?await collect(opts,extractor,options.offlineDir?undefined:clientFor?.(id)):id==='pfb'?await collectPfb(opts,extractor,options.offlineDir?undefined:clientFor?.(id)):id==='kino'?await collectCinema(opts,extractor,options.offlineDir?undefined:clientFor?.(id)):id==='escapetime'?await collectEscapetime(opts,extractor,options.offlineDir?undefined:clientFor?.(id)):await collectUniversity(id,opts,extractor,options.offlineDir?undefined:clientFor?.(id));
      outputs.push(r);reports.push({...r.report,id,status:r.report.collection_complete?'ok':'partial'});
    }catch(error){
      const now=new Date().toISOString();
      reports.push({id,status:'failed',fatal_error:String(error),started_at:now,finished_at:now,mode:options.offlineDir?'offline':'live',engine:extractor.engine,window:options.window,source:SOURCE_URLS[id],discovered:0,source_events_processed:0,source_events_unprocessed:0,detail_pages:0,detail_requests:0,listing_fallbacks:0,hydration_requests:0,fetch_errors:1,outside_window:0,events_total:0,rejected_total:0,collection_complete:false,limits:{max_events_per_url:options.maxEvents??MAX_EVENTS_PER_URL,max_details:options.maxDetails,max_event_page_requests:MAX_EVENT_PAGE_REQUESTS},event_limit_reached:false,events_omitted_by_limit:0,stop_reason:'completed',notices:[{code:'SOURCE_FAILED',message:String(error)}],audits:[]});
      options.onProgress?.({stage:'finalize',completed:1,total:1,message:`[${id}] Blad zrodla: ${String(error)}`,errors:1});
    }
  }
  if(!outputs.length)throw new Error('ALL_SOURCES_FAILED: '+reports.map(r=>`${r.id}: ${r.fatal_error}`).join('; '));
  const events=deduplicate(outputs.flatMap(o=>o.events));const rejected=outputs.flatMap(o=>o.rejected);
  const sum=(field:'discovered'|'source_events_processed'|'source_events_unprocessed'|'detail_pages'|'detail_requests'|'listing_fallbacks'|'hydration_requests'|'fetch_errors'|'outside_window'|'events_omitted_by_limit')=>reports.reduce((n,r)=>n+r[field],0);
  return {events,rejected,report:{...outputs[0]!.report,source:sources.length===1?SOURCE_URLS[sources[0]!]:'multiple',finished_at:new Date().toISOString(),
    discovered:sum('discovered'),source_events_processed:sum('source_events_processed'),source_events_unprocessed:sum('source_events_unprocessed'),detail_pages:sum('detail_pages'),detail_requests:sum('detail_requests'),listing_fallbacks:sum('listing_fallbacks'),hydration_requests:sum('hydration_requests'),fetch_errors:sum('fetch_errors'),outside_window:sum('outside_window'),events_omitted_by_limit:sum('events_omitted_by_limit'),
    events_total:events.length,rejected_total:rejected.length,collection_complete:reports.every(r=>r.collection_complete),event_limit_reached:reports.some(r=>r.event_limit_reached),stop_reason:reports.find(r=>r.stop_reason!=='completed')?.stop_reason??'completed',notices:reports.flatMap(r=>r.notices),audits:reports.flatMap(r=>r.audits),sources:reports,sources_failed:reports.filter(r=>r.status==='failed').length}};
}
