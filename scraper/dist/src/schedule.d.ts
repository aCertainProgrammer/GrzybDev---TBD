import type { DateSpan, ListingCard, Notice, Occurrence, RawDetail, ScheduleType } from "./types.js";
export interface ScheduleResult {
    sessions: Occurrence[];
    span: DateSpan | null;
    kind: ScheduleType;
    duration: number | null;
    notices: Notice[];
}
export declare function durationFromDescription(text: string): number | null;
export declare function dailyRanges(text: string): {
    start: string;
    end: string;
}[];
interface OpeningRule {
    day: number;
    month: number;
    closed: boolean;
    ranges: {
        start: string;
        end: string;
    }[];
}
export interface OpeningHours {
    weekdays: Map<number, {
        start: string;
        end: string;
    }[]>;
    exceptions: OpeningRule[];
}
export declare function openingHours(text: string): OpeningHours;
export declare function openingFor(schedule: OpeningHours, date: string): {
    closed: boolean;
    ranges: {
        start: string;
        end: string;
    }[];
} | null;
export declare function buildSchedule(raw: RawDetail, listing: ListingCard | undefined): ScheduleResult;
export interface Child {
    title: string;
    description: string;
    sessions: Occurrence[];
    kind: ScheduleType;
}
export declare function nestedProgram(text: string, anchorYear: number): {
    children: Child[];
    unparsed: string[];
};
export {};
