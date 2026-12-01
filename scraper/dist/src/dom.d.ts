import type { Engine, RawDetail, RawListing } from "./types.js";
export interface Query {
    select?: string;
    next?: string;
    attr?: string;
    many?: boolean;
    lines?: boolean;
    fields?: Record<string, Query>;
}
export declare class HtmlExtractor {
    readonly engine: Engine;
    private load?;
    constructor(engine?: Engine);
    extract(html: string, plan: Record<string, Query>): unknown;
    listing(html: string): RawListing;
    detail(html: string): RawDetail;
}
