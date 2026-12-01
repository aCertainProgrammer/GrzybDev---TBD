import type { PfbCard, PfbDetail } from './dom.js';
import type { Event, ParseResult, Settings } from '../types.js';
export interface PfbSlot {
    date: string;
    start: string | null;
    end: string | null;
    endDate?: string;
}
export declare function pfbDate(text: string): PfbSlot | null;
export declare function cardPfbDate(card: PfbCard): PfbSlot | null;
export declare function pfbCancelled(title: string, price: string, description?: string): boolean;
/** Independent adapter: no changes to JZG/UG/PG parsing or global schema. */
export declare function parsePfbEvent(raw: PfbDetail, url: string, card: PfbCard | undefined, settings: Settings): ParseResult;
export declare function validatePfbEvent(event: Event): string[];
