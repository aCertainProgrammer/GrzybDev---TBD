import type { Event, ListingCard, ParseResult, RawDetail, Settings } from "./types.js";
export declare function emptyDetail(): RawDetail;
export declare function validateEvent(e: Event): string[];
export declare function parseEvent(raw: RawDetail, url: string, card: ListingCard | undefined, settings: Settings): ParseResult;
export declare function deduplicate(events: Event[]): Event[];
