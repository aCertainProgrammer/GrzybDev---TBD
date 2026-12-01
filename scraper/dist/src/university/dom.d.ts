import { HtmlExtractor } from '../dom.js';
export type University = 'ug' | 'pg';
export declare const UNIVERSITIES: {
    readonly ug: {
        readonly url: "https://ug.edu.pl/news/pl/events";
        readonly origin: "https://ug.edu.pl";
        readonly name: "Uniwersytet Gdański";
    };
    readonly pg: {
        readonly url: "https://pg.edu.pl/wydarzenia";
        readonly origin: "https://pg.edu.pl";
        readonly name: "Politechnika Gdańska";
    };
};
export interface UniCard {
    href: string;
    title: string;
    dates: string;
    time: string;
    place: string;
    description: string;
    tags: string[];
}
export interface UniListing {
    cards: UniCard[];
    next: string[];
    recognized: string;
}
export interface UniTime {
    iso: string;
    text: string;
}
export interface UniDetail {
    title: string;
    canonical: string;
    groups: {
        text: string;
        times: UniTime[];
    }[];
    headerDates: UniTime[];
    headerDateText: string;
    headerTime: string;
    place: string;
    description: string;
    tags: string[];
    jsonLd: string[];
}
export declare function universityListing(extractor: HtmlExtractor, html: string, source: University): UniListing;
export declare function universityDetail(extractor: HtmlExtractor, html: string, source: University): UniDetail;
export declare function universityId(url: string, source: University): string | null;
export declare function universityUrl(href: string, base: string, source: University): string | null;
