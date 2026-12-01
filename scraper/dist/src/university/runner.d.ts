import { HtmlExtractor } from '../dom.js';
import type { RunOptions, RunOutput } from '../runner.js';
import type { University } from './dom.js';
import type { Transport } from '../http.js';
export declare function collectUniversity(source: University, options: RunOptions, extractor: HtmlExtractor, client?: Transport): Promise<RunOutput>;
