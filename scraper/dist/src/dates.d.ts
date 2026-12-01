import type { DateSpan, Evidence, Occurrence, Window } from "./types.js";
export declare const ZONE = "Europe/Warsaw";
export declare const clean: (s: string | null | undefined) => string;
export declare const fold: (s: string) => string;
export declare const MONTH_PATTERN: string;
export declare function isoDate(y: number, m: number, d: number): string | null;
export declare function isDate(s: string): boolean;
export declare function addDays(s: string, days: number): string;
export declare function todayWarsaw(): string;
export declare function makeWindow(from?: string, days?: number): Window;
export declare function inWindow(from: string, to: string | undefined, window: Window): boolean;
export declare function weekday(date: string): number;
export declare function dateTime(date: string, time: string | null): string | null;
export declare function validTime(t: string): boolean;
export declare function timeValues(text: string): string[];
export declare function minutesBetween(start: string, end: string): number;
export interface DateToken {
    date: string;
    index: number;
    end: number;
}
export declare function dateTokens(input: string, anchorYear?: number): DateToken[];
export declare function parseDateField(text: string, source: Evidence): {
    sessions: Occurrence[];
    span: DateSpan | null;
};
export declare function uniqueSessions(sessions: Occurrence[]): Occurrence[];
export declare function timeRanges(text: string): {
    start: string;
    end: string;
}[];
export declare function localInstant(date: string, time: string): number | null;
export declare function elapsedMinutes(date: string, start: string, endDate: string, end: string): number | null;
export declare function plusMinutes(date: string, time: string, minutes: number): {
    date: string;
    time: string;
} | null;
export declare function programDates(text: string, anchorYear: number): string[];
