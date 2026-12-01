import { HtmlExtractor } from '../dom.js';
import type { Query } from '../dom.js';
export type University = 'ug' | 'pg';
export const UNIVERSITIES = {
  ug: { url:'https://ug.edu.pl/news/pl/events', origin:'https://ug.edu.pl', name:'Uniwersytet Gda\u0144ski' },
  pg: { url:'https://pg.edu.pl/wydarzenia', origin:'https://pg.edu.pl', name:'Politechnika Gda\u0144ska' },
} as const;
export interface UniCard { href:string;title:string;dates:string;time:string;place:string;description:string;tags:string[] }
export interface UniListing { cards:UniCard[];next:string[];recognized:string }
export interface UniTime { iso:string;text:string }
export interface UniDetail { title:string;canonical:string;groups:{text:string;times:UniTime[]}[];headerDates:UniTime[];headerDateText:string;headerTime:string;place:string;description:string;tags:string[];jsonLd:string[] }
const UG_LIST: Record<string,Query> = {
  cards:{select:'.view-id-wydarzenia .row.mx-0',many:true,fields:{
    href:{select:'h3 a[href]',attr:'href'},title:{select:'h3 a[href]'},dates:{select:'b.text-primary',lines:true},
    time:{select:'.never-hour-field'},place:{select:'.mt-2 p'},description:{select:'h3 p'},tags:{select:'.never-tags',many:true},
  }},next:{select:'.view-id-wydarzenia a[rel="next"], .view-id-wydarzenia .pager__item--next a, .view-id-wydarzenia .pager__item a[title="Go to next page"]',attr:'href',many:true},
  recognized:{select:'.view-id-wydarzenia',attr:'class'},
};
const PG_LIST: Record<string,Query> = {
  cards:{select:'main .events-view-wrapper a.event',many:true,fields:{
    href:{attr:'href'},title:{select:'h2'},dates:{select:'.col-span-4 .text-heading-4'},time:{select:'.time'},
    place:{select:'.event-location'},description:{select:'.col-span-6 p'},tags:{select:'.never-tags',many:true},
  }}, next:{select:'main .pager__item--next a, main a[rel="next"]',attr:'href',many:true},recognized:{select:'main .events-view-wrapper',attr:'class'},
};
const UG_DETAIL:Record<string,Query>={
  title:{select:'main .node-title'}, canonical:{select:'link[rel="canonical"]',attr:'href'},
  groups:{select:'article.node--type-wydarzenie .field--name-field-data-wydarzenia > .field__item',many:true,fields:{
    text:{},times:{select:'time',many:true,fields:{iso:{attr:'datetime'},text:{}}},
  }},headerDates:{select:'.never-dates',many:true,fields:{iso:{},text:{}}},headerDateText:{select:'.never-dates'},headerTime:{select:'.never-time'},
  place:{select:'article.node--type-wydarzenie .field--name-field-miejsce-wydarzenia'},
  description:{select:'article.node--type-wydarzenie .field--name-field-body-paragraphs',lines:true},
  tags:{select:'article.node--type-wydarzenie .field--name-field-tags a',many:true},jsonLd:{select:'script[type="application/ld+json"]',many:true},
};
const PG_DETAIL:Record<string,Query>={
  title:{select:'main h1.page-header__title'},canonical:{select:'link[rel="canonical"]',attr:'href'},
  groups:{select:'.never-groups',many:true,fields:{text:{},times:{select:'time',many:true,fields:{iso:{attr:'datetime'},text:{}}}}},
  headerDates:{select:'main .page-header__event-date time',many:true,fields:{iso:{attr:'datetime'},text:{}}},
  headerDateText:{select:'main .page-header__event-date'},headerTime:{select:'main .page-header__event-time'},
  place:{select:'main .page-header__event-location'},description:{select:'main .event-page__wrapper',lines:true},
  tags:{select:'main a[href*="event_categories="]',many:true},jsonLd:{select:'script[type="application/ld+json"]',many:true},
};
export function universityListing(extractor:HtmlExtractor,html:string,source:University):UniListing {return extractor.extract(html,source==='ug'?UG_LIST:PG_LIST) as UniListing;}
export function universityDetail(extractor:HtmlExtractor,html:string,source:University):UniDetail {return extractor.extract(html,source==='ug'?UG_DETAIL:PG_DETAIL) as UniDetail;}
export function universityId(url:string,source:University):string|null{
  try{const u=new URL(url);if(u.origin!==UNIVERSITIES[source].origin||u.username||u.password||u.port)return null;
    return (source==='ug'? /^\/news\/pl\/event\/(\d+)\// : /^\/wydarzenia\/(\d+)-/).exec(u.pathname)?.[1]??null;
  }catch{return null;}
}
export function universityUrl(href:string,base:string,source:University):string|null{
  try{const u=new URL(href,base);u.hash='';return universityId(u.href,source)?u.href:null;}catch{return null;}
}
