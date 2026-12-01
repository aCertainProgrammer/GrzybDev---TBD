import { stripVTControlCharacters } from 'node:util';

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

const LABELS: Record<ProgressStage, string> = {
  listing: 'Lista', files: 'Pliki HTML', details: 'Szczegoly', finalize: 'Walidacja', write: 'Zapis',
};

/** Page titles and error messages must never inject terminal control sequences. */
export function safeProgressText(value: string): string {
  return stripVTControlCharacters(value).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').replace(/\s+/g, ' ').trim();
}

/** No dependency, stdout pollution, cursor hiding, or fake overall percentage. */
export class TerminalProgress {
  private readonly stream: ProgressStream;
  private readonly mode: ProgressMode;
  private readonly tty: boolean;
  private readonly now: () => number;
  private readonly startedAt: number;
  private state?: ProgressUpdate;
  private activity = '';
  private timer?: ReturnType<typeof setInterval>;
  private closed = false;
  private frame = 0;
  private lastPlainKey = '';

  constructor(options: ProgressOptions = {}) {
    this.stream = options.stream ?? process.stderr;
    this.mode = options.mode ?? 'auto';
    this.tty = this.mode === 'auto' && !!this.stream.isTTY;
    this.now = options.now ?? Date.now;
    this.startedAt = this.now();
    if (this.tty && (options.refreshMs ?? 250) > 0) {
      this.timer = setInterval(() => this.render(), options.refreshMs ?? 250);
      this.timer.unref();
    }
  }

  update(update: ProgressUpdate): void {
    if (this.closed || this.mode === 'off') return;
    this.state = { ...update, message: safeProgressText(update.message) };
    this.activity = '';
    this.render();
  }

  /** HTTP waiting/retry/cache status while the current stage is in progress. */
  status(message: string): void {
    if (this.closed || this.mode === 'off' || !this.state) return;
    this.activity = safeProgressText(message);
    this.render();
  }

  private render(): void {
    if (this.closed || this.mode === 'off' || !this.state) return;
    const s = this.state;
    const total = s.total;
    const done = Math.max(0, Math.min(s.completed, total ?? s.completed));
    const key = `${s.stage}|${done}|${total}|${s.message}|${this.activity}`;
    // CI/log files get newline records only when something changes, not timer ticks.
    if (!this.tty && key === this.lastPlainKey) return;
    this.lastPlainKey = key;
    const elapsed = Math.max(0, Math.floor((this.now() - this.startedAt) / 1000));
    const fraction = total !== null && total > 0 ? done / total : 0;
    const marker = total === null
      ? `[${'|/-\\'[this.frame++ % 4]}]`
      : `[${'#'.repeat(Math.floor(fraction * 16))}${'.'.repeat(16 - Math.floor(fraction * 16))}]`;
    const count = total === null ? '' : `${done}/${total} ${total > 0 ? Math.floor(fraction * 100) : 0}% `;
    const stats = s.events === undefined ? '' : `| eventy ${s.events} | bledy ${s.errors ?? 0} | z listy ${s.fallbacks ?? 0} `;
    const text = `${LABELS[s.stage]} ${marker} ${count}| ${elapsed}s ${stats}| ${this.activity || s.message}`;
    if (this.tty) {
      const width = Math.max(1, (this.stream.columns ?? 120) - 1);
      this.stream.write('\r\x1b[2K' + Array.from(text).slice(0, width).join(''));
    } else {
      this.stream.write(text + '\n');
    }
  }

  close(message?: string): void {
    if (this.closed) return;
    if (this.timer) clearInterval(this.timer);
    if (this.mode !== 'off') {
      if (this.tty && this.state) this.stream.write('\n');
      if (message) this.stream.write(safeProgressText(message) + '\n');
    }
    this.closed = true;
  }
}
