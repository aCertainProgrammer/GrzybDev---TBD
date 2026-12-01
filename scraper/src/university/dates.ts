import { clean, fold, dateTokens, isDate, isoDate, timeValues, timeRanges, ZONE } from '../dates.js';
import type { UniTime } from './dom.js';
export interface UniSlot {date:string;endDate?:string;start:string|null;end:string|null;range:boolean;dateSource:'sidebar'|'listing'|'description';timeSource:string;boundaryStart?:string|null;boundaryEnd?:string|null}
const months=['sty','lut','mar','kwi','maj','cze','lip','sie','wrz','paz','lis','gru'];
/** Only applied to an isolated hour field, never to an entire article or date. */
export function normalizeHours(s:string):string{return clean(s).replace(/(?<![\d.])(\d{1,2})\.([0-5]\d)(?![\d.])/g,'$1:$2');}
export function sourceDates(s:string):string[]{
  const tokens=dateTokens(s);if(tokens.length)return tokens.map(x=>x.date);
  const f=fold(s), year=/(20\d{2})/.exec(f)?.[1];if(!year)return [];
  const found=[...f.matchAll(new RegExp(`\\b(\\d{1,2})\\s+(${months.join('|')})(?:\\s+(20\\d{2}))?\\b`,'g'))];
  const ds=found.map(m=>isoDate(Number(m[3]??year),months.indexOf(m[2]!)+1,Number(m[1]))).filter((x):x is string=>x!==null);
  // Shared end-year across a December-January range.
  if(ds.length===2&&ds[0]!>ds[1]!&&/[-\u2013\u2014]/.test(s)&&!found[0]?.[3])ds[0]=`${Number(ds[0]!.slice(0,4))-1}${ds[0]!.slice(4)}`;
  return ds;
}
export function parseUniTime(t:UniTime):{date:string;time:string|null}|null {
  const dates=dateTokens(t.text); if(dates[0])return {date:dates[0].date,time:timeValues(t.text.slice(dates[0].end))[0]??null};
  if(isDate(t.iso))return {date:t.iso,time:null};
  // Explicit timezone is required; never use the machine's local timezone.
  if(!/[Zz]$|[+-]\d{2}:?\d{2}$/.test(t.iso))return null;
  const ms=Date.parse(t.iso);if(!Number.isFinite(ms))return null;
  const p=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:ZONE,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(ms).map(x=>[x.type,x.value]));
  return {date:`${p.year}-${p.month}-${p.day}`,time:`${p.hour}:${p.minute}`};
}
export function slotsFromListing(datesText:string,hours:string):UniSlot[]{
  const ds=sourceDates(datesText); if(!ds.length)return [];
  const range=ds.length===2&&/\s[-\u2013\u2014]\s/.test(datesText);
  const ht=normalizeHours(hours),ranges=timeRanges(ht),vals=timeValues(ht);
  if(range)return [{date:ds[0]!,endDate:ds[1]!,start:null,end:null,range:true,dateSource:'listing',timeSource:'listing.range',boundaryStart:ranges[0]?.start??null,boundaryEnd:ranges[0]?.end??null}];
  const embedded=timeValues(datesText);
  return ds.map((d,i)=>({date:d,start:ranges[0]?.start??vals[0]??embedded[i]??null,end:ranges[0]?.end??null,range:false,dateSource:'listing',timeSource:'listing'}));
}
