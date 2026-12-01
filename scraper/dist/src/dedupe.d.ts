import type { Event } from './types.js';
export interface DuplicateMerge {
    kept_id: string;
    removed_id: string;
    kept_url: string;
    removed_url: string;
    reason: string;
}
export declare function deduplicateDetailed(events: Event[]): {
    events: Event[];
    merges: DuplicateMerge[];
};
