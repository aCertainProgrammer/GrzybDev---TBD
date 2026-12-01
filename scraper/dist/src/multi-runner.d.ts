import type { HtmlExtractor } from './dom.js';
import type { Transport } from './http.js';
import type { RunOptions, RunOutput } from './runner.js';
export type SourceId = 'jzg' | 'ug' | 'pg' | 'pfb';
export declare const SOURCE_URLS: {
    jzg: string;
    ug: "https://ug.edu.pl/news/pl/events";
    pg: "https://pg.edu.pl/wydarzenia";
    pfb: "https://www.filharmonia.gda.pl/repertuar";
};
export type SourceReport = RunOutput['report'] & {
    id: SourceId;
    status: 'ok' | 'partial' | 'failed';
    fatal_error?: string;
};
export interface MultiRunOutput extends Omit<RunOutput, 'report'> {
    report: RunOutput['report'] & {
        sources: SourceReport[];
        sources_failed: number;
    };
}
export declare function parseSources(value: string): SourceId[];
export declare function collectSources(sources: SourceId[], options: RunOptions, extractor: HtmlExtractor, clientFor?: (id: SourceId) => Transport): Promise<MultiRunOutput>;
