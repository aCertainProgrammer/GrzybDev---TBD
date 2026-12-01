export declare const USER_AGENT = "GdanskNaDzisScraper/2.0";
export interface HttpResponse {
    html: string;
    url: string;
    cached: boolean;
}
export interface Transport {
    request(url: string, method?: "GET" | "POST", body?: URLSearchParams): Promise<HttpResponse>;
}
export interface HttpOptions {
    origin?: string;
    delayMs: number;
    timeoutMs: number;
    retries: number;
    cacheDir: string;
    cacheHours: number;
    onStatus?: (message: string) => void;
}
interface Rule {
    allow: boolean;
    path: string;
}
export declare function robotRules(text: string, agent?: string): {
    rules: Rule[];
    delay: number;
};
export declare function allowed(rules: Rule[], url: string): boolean;
export declare function retryDelay(value: string | null, attempt: number, now?: number): number;
export declare class HttpClient implements Transport {
    private options;
    private fetcher;
    private jar;
    private initialized;
    private rules;
    private crawlDelay;
    private queue;
    private lastStart;
    readonly notices: string[];
    private readonly origin;
    constructor(options: HttpOptions, fetcher?: typeof fetch);
    private safe;
    private wire;
    private initialize;
    request(url: string, method?: "GET" | "POST", body?: URLSearchParams, redirects?: number): Promise<HttpResponse>;
}
export {};
