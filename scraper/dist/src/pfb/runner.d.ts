import { HtmlExtractor } from '../dom.js';
import type { RunOptions, RunOutput } from '../runner.js';
import type { Transport } from '../http.js';
/** A separate runner keeps every previous adapter and its filtering unchanged. */
export declare function collectPfb(options: RunOptions, extractor: HtmlExtractor, client?: Transport): Promise<RunOutput>;
