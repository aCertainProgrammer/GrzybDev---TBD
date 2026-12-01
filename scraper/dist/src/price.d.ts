import type { Event, RawDetail } from "./types.js";
type Cost = Event['cost'];
export declare function parsePrice(text: string, dedicated?: boolean): Cost;
export declare function priceFrom(raw: RawDetail): {
    cost: Cost;
    source: string;
};
export {};
