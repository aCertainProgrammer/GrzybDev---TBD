import type { University, UniDetail, UniCard } from './dom.js';
import type { ParseResult, Settings } from '../types.js';
export declare function parseUniversityEvent(source: University, raw: UniDetail, url: string, card: UniCard | undefined, settings: Settings): ParseResult;
export declare function blankUniversityDetail(): UniDetail;
