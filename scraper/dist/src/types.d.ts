export type Engine = "cheerio" | "python";
export type Evidence = "sidebar" | "listing" | "description";
export type ScheduleType = "fixed" | "availability" | "date_range" | "unknown";
export interface Window {
    from: string;
    to: string;
}
export interface Occurrence {
    date: string;
    start: string | null;
    end: string | null;
    endDate?: string;
    source: Evidence;
    timeSource: string;
    endSource?: string;
}
export interface DateSpan {
    from: string;
    to: string;
    start: string | null;
    end: string | null;
    source: Evidence;
}
export interface Section {
    label: string;
    content: string;
}
export interface RawCard {
    href: string;
    aria: string;
    title: string;
    datebox: string;
    place: string;
    tags: string[];
    amenities: string[];
    description: string;
    classes: string;
}
export interface RawListing {
    cards: RawCard[];
    scripts: string[];
    countText: string;
    base: string;
    inputs: {
        name: string;
        type: string;
        value: string;
        checked: string;
        disabled: string;
    }[];
    selects: {
        name: string;
        value: string;
    }[];
}
export interface RawDetail {
    title: string;
    description: string;
    sections: Section[];
    nextDates: string[];
    place: string;
    tags: string[];
    amenities: string[];
    scripts: string[];
    ogUrl: string;
    gadresId: string;
}
export interface ListingCard {
    id: string;
    url: string;
    title: string;
    place: string | null;
    tags: string[];
    amenities: string[];
    description: string;
    occurrences: Occurrence[];
    district: string | null;
}
export interface Location {
    name: string | null;
    address: string | null;
    district: string | null;
    lat: number | null;
    lng: number | null;
}
export interface Event {
    id: string;
    type: "activity";
    event_date: string;
    event_end_date?: string;
    start_date_time: string | null;
    end_date_time: string | null;
    schedule_type: ScheduleType;
    duration_minutes: number | null;
    title: string;
    category: string;
    tags: string[];
    description: string;
    location: Location;
    cost: {
        amount_pln: number | null;
        display: string;
    };
    is_indoor: boolean | null;
    accessibility: {
        step_free_access: boolean | null;
        elevator: boolean | null;
        accessible_toilet: boolean | null;
        induction_loop: boolean | null;
    };
    source: {
        name: string;
        url: string;
    };
    parent_id?: string;
}
export interface Notice {
    code: string;
    message: string;
    event_id?: string;
    date?: string;
    chosen?: string;
    alternative?: string;
}
export interface Rejected {
    source_id: string;
    url: string;
    title: string;
    code: string;
    message: string;
    scope: "event" | "subevent";
}
export interface Audit {
    event_id: string;
    source_id: string;
    date_source: Evidence;
    start_source: string;
    end_source: string | null;
    location_sources: string[];
    price_source: string;
    boundary_start?: string | null;
    boundary_end?: string | null;
}
export interface ParseResult {
    events: Event[];
    rejected: Rejected[];
    notices: Notice[];
    audits: Audit[];
    outsideWindow: number;
}
export interface Venue {
    aliases: string[];
    city: string;
    address?: string;
    source: string;
    checked_at: string;
}
export interface Settings {
    window: Window;
    includeSubevents: boolean;
    venues: Venue[];
}
