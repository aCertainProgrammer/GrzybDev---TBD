import type { UniTime } from './dom.js';
export interface UniSlot {
    date: string;
    endDate?: string;
    start: string | null;
    end: string | null;
    range: boolean;
    dateSource: 'sidebar' | 'listing' | 'description';
    timeSource: string;
    boundaryStart?: string | null;
    boundaryEnd?: string | null;
}
/** Only applied to an isolated hour field, never to an entire article or date. */
export declare function normalizeHours(s: string): string;
export declare function sourceDates(s: string): string[];
export declare function parseUniTime(t: UniTime): {
    date: string;
    time: string | null;
} | null;
export declare function slotsFromListing(datesText: string, hours: string): UniSlot[];
