export type ProgressMode = 'auto' | 'plain' | 'off';
export type ProgressStage = 'listing' | 'files' | 'details' | 'finalize' | 'write';
export interface ProgressUpdate {
    stage: ProgressStage;
    completed: number;
    total: number | null;
    message: string;
    events?: number;
    errors?: number;
    fallbacks?: number;
}
export type ProgressSink = (update: ProgressUpdate) => void;
export interface ProgressStream {
    isTTY?: boolean;
    columns?: number;
    write(text: string): unknown;
}
export interface ProgressOptions {
    mode?: ProgressMode;
    stream?: ProgressStream;
    now?: () => number;
    refreshMs?: number;
}
/** Page titles and error messages must never inject terminal control sequences. */
export declare function safeProgressText(value: string): string;
/** No dependency, stdout pollution, cursor hiding, or fake overall percentage. */
export declare class TerminalProgress {
    private readonly stream;
    private readonly mode;
    private readonly tty;
    private readonly now;
    private readonly startedAt;
    private state?;
    private activity;
    private timer?;
    private closed;
    private frame;
    private lastPlainKey;
    constructor(options?: ProgressOptions);
    update(update: ProgressUpdate): void;
    /** HTTP waiting/retry/cache status while the current stage is in progress. */
    status(message: string): void;
    private render;
    close(message?: string): void;
}
