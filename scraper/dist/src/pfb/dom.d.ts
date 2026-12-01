import { HtmlExtractor } from '../dom.js';
export declare const PFB: {
    readonly origin: "https://www.filharmonia.gda.pl";
    readonly url: "https://www.filharmonia.gda.pl/repertuar";
    readonly name: "Polska Filharmonia Bałtycka im. F. Chopina w Gdańsku";
};
export interface PfbCard {
    href: string;
    title: string;
    dates: string;
    dateBadge: string;
    place: string;
    price: string;
    description: string;
    registration: string;
    venueContacts?: string[];
}
export interface PfbLink {
    href: string;
    title: string;
    aria: string;
    nextIcon: string;
}
export interface PfbListing {
    cards: PfbCard[];
    pages: PfbLink[];
    recognized: string;
    venueContacts: string[];
}
export interface PfbProperty {
    label: string;
    value: string;
}
export interface PfbDetail {
    title: string;
    canonical: string;
    recognized: string;
    description: string;
    properties: PfbProperty[];
    registration: string;
    venueContacts: string[];
}
export declare function pfbListing(extractor: HtmlExtractor, html: string): PfbListing;
export declare function pfbDetail(extractor: HtmlExtractor, html: string): PfbDetail;
export declare function blankPfbDetail(): PfbDetail;
export declare function pfbId(url: string): string | null;
export declare function pfbUrl(href: string, base?: string): string | null;
/** Use only pagination URLs actually present in the page, not guessed endpoints. */
export declare function nextPfbPage(pages: PfbLink[], current: string): string | null;
