import type { ListingCard, RawListing, Window } from "./types.js";
export declare const BASE = "https://jestemzgdanska.pl/pl/wydarzenia";
export declare function eventId(url: string): string | null;
export declare function eventUrl(href: string, base?: string): string | null;
export declare function parseListing(raw: RawListing, base?: string): ListingCard[];
export declare function mergeCards(cards: ListingCard[]): ListingCard[];
export declare function formFor(raw: RawListing, window: Window): URLSearchParams;
export declare function discoverEndpoint(raw: RawListing, base?: string): string | null;
export declare function listingCount(raw: RawListing): number | null;
