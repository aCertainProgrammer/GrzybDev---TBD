import { HtmlExtractor } from './dom.js';
import type { Transport } from './http.js';
import type { ProgressSink } from './progress.js';
import type { Audit, Event, Notice, Rejected, Settings } from './types.js';
export interface RunOptions extends Settings {
    offlineDir?: string;
    maxDetails: number;
    maxEvents?: number;
    hydrateDates: boolean;
    listingFallback: boolean;
    maxHydrationRequests: number;
    onProgress?: ProgressSink;
}
export interface RunOutput {
    events: Event[];
    report: {
        started_at: string;
        finished_at: string;
        mode: string;
        engine: string;
        window: Settings['window'];
        source: string;
        discovered: number;
        source_events_processed: number;
        source_events_unprocessed: number;
        detail_pages: number;
        detail_requests: number;
        listing_fallbacks: number;
        hydration_requests: number;
        fetch_errors: number;
        outside_window: number;
        events_total: number;
        rejected_total: number;
        collection_complete: boolean;
        limits: {
            max_events_per_url: number;
            max_details: number;
            max_event_page_requests: number;
        };
        event_limit_reached: boolean;
        events_omitted_by_limit: number;
        stop_reason: 'completed' | 'event_limit' | 'detail_limit' | 'request_limit';
        notices: Notice[];
        audits: Audit[];
    };
    rejected: Rejected[];
}
/** Dedicated JZG collector. Other sources are orchestrated separately. */
export declare function collect(options: RunOptions, extractor: HtmlExtractor, client?: Transport): Promise<RunOutput>;
