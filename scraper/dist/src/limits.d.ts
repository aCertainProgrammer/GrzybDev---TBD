/** Hard safety ceilings for the each enabled listing/source URL. */
export declare const MAX_EVENTS_PER_URL = 200;
export declare const MAX_DETAILS_PER_URL = 200;
export declare const MAX_EVENT_PAGE_REQUESTS = 200;
export declare function boundedLimit(value: number | undefined, fallback: number, min: number, max: number, name: string): number;
