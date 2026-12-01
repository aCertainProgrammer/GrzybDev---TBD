import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
export const USER_AGENT = "GdanskNaDzisScraper/2.0";
export function robotRules(text, agent = USER_AGENT) {
    const groups = [];
    let current = null, directives = false;
    for (const raw of text.split(/\r?\n/)) {
        const line = raw.split('#')[0].trim();
        const m = /^([\w-]+)\s*:\s*(.*)$/.exec(line);
        if (!m)
            continue;
        const k = m[1].toLowerCase(), v = m[2].trim();
        if (k === 'user-agent') {
            if (!current || directives) {
                current = { agents: [], rules: [], delay: 0 };
                groups.push(current);
                directives = false;
            }
            current.agents.push(v.toLowerCase());
        }
        else if (current && (k === 'allow' || k === 'disallow')) {
            directives = true;
            if (v)
                current.rules.push({ allow: k === 'allow', path: v });
        }
        else if (current && k === 'crawl-delay') {
            directives = true;
            const n = Number(v);
            if (Number.isFinite(n) && n >= 0)
                current.delay = n * 1000;
        }
    }
    const ranked = groups.map(g => ({ g, n: Math.max(-1, ...g.agents.map(a => a === '*' ? 0 : agent.toLowerCase().includes(a) ? a.length : -1)) }));
    const best = Math.max(-1, ...ranked.map(g => g.n));
    const selected = ranked.filter(g => g.n === best && best >= 0);
    return { rules: selected.flatMap(x => x.g.rules), delay: Math.max(0, ...selected.map(x => x.g.delay)) };
}
export function allowed(rules, url) {
    const u = new URL(url), target = u.pathname + u.search;
    const matches = rules.filter(r => {
        const anchored = r.path.endsWith('$'), body = anchored ? r.path.slice(0, -1) : r.path;
        const pattern = '^' + body.split('*').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : '');
        return new RegExp(pattern).test(target);
    }).sort((a, b) => b.path.replace(/\*/g, '').length - a.path.replace(/\*/g, '').length || Number(b.allow) - Number(a.allow));
    return matches[0]?.allow ?? true;
}
export function retryDelay(value, attempt, now = Date.now()) {
    if (value) {
        const seconds = Number(value);
        const delay = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - now;
        if (Number.isFinite(delay) && delay >= 0)
            return delay;
    }
    return 1000 * 2 ** attempt;
}
class CookieJar {
    entries = new Map();
    ingest(headers) {
        for (const text of headers.getSetCookie()) {
            const parts = text.split(';'), pair = parts.shift(), idx = pair.indexOf('=');
            if (idx < 1)
                continue;
            const name = pair.slice(0, idx).trim(), value = pair.slice(idx + 1);
            let path = '/', expires = Infinity;
            for (const attr of parts) {
                const [k, ...rest] = attr.trim().split('=');
                const v = rest.join('=');
                if (k?.toLowerCase() === 'path')
                    path = v;
                if (k?.toLowerCase() === 'max-age')
                    expires = Date.now() + Number(v) * 1000;
            }
            if (/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) && !/[\r\n]/.test(value))
                this.entries.set(`${name}|${path}`, { name, value, path, expires });
        }
    }
    header(url) { const path = new URL(url).pathname; return [...this.entries.values()].filter(c => c.expires > Date.now() && (path === c.path || path.startsWith(c.path.endsWith('/') ? c.path : c.path + '/'))).map(c => `${c.name}=${c.value}`).join('; '); }
}
export class HttpClient {
    options;
    fetcher;
    jar = new CookieJar();
    initialized = null;
    rules = [];
    crawlDelay = 0;
    queue = Promise.resolve();
    lastStart = 0;
    notices = [];
    origin;
    constructor(options, fetcher = fetch) {
        this.options = options;
        this.fetcher = fetcher;
        this.origin = options.origin ?? 'https://jestemzgdanska.pl';
        if (!['https://jestemzgdanska.pl', 'https://ug.edu.pl', 'https://pg.edu.pl', 'https://www.filharmonia.gda.pl'].includes(this.origin))
            throw new Error('URL_NOT_ALLOWED: unsupported source origin');
    }
    safe(url) { const u = new URL(url); if (u.protocol !== 'https:' || u.origin !== this.origin || u.port || u.username || u.password)
        throw new Error(`URL_NOT_ALLOWED: ${url}`); }
    async wire(url, method, body) {
        const work = async () => {
            const delay = Math.max(this.options.delayMs, this.crawlDelay) - (Date.now() - this.lastStart);
            if (delay > 0) {
                this.options.onStatus?.(`Pauza ${Math.ceil(delay)}ms (limit zapytan / robots.txt)`);
                await sleep(delay);
            }
            this.lastStart = Date.now();
            this.options.onStatus?.(`${method} ${url}`);
            const signal = AbortSignal.timeout(this.options.timeoutMs);
            const headers = { 'User-Agent': USER_AGENT, Accept: 'text/html,text/plain;q=0.9', 'Accept-Language': 'pl-PL,pl;q=0.9' };
            const cookie = this.jar.header(url);
            if (cookie)
                headers.Cookie = cookie;
            if (method === 'POST') {
                headers['Content-Type'] = 'application/x-www-form-urlencoded';
                headers.Origin = this.origin;
                headers.Referer = this.origin + (this.origin.includes('jestemzgdanska') ? '/pl/wydarzenia' : '/');
                headers['X-Requested-With'] = 'XMLHttpRequest';
            }
            const response = await this.fetcher(url, { method, headers, body: method === 'POST' ? body?.toString() : undefined, redirect: 'manual', signal });
            this.jar.ingest(response.headers);
            const reader = response.body?.getReader();
            let size = 0;
            const chunks = [];
            if (reader) {
                for (;;) {
                    const { done, value } = await reader.read();
                    if (done)
                        break;
                    size += value.length;
                    if (size > 8_000_000) {
                        await reader.cancel();
                        throw new Error('RESPONSE_TOO_LARGE');
                    }
                    chunks.push(value);
                }
            }
            this.options.onStatus?.(`HTTP ${response.status}: ${url}`);
            return { response, html: Buffer.concat(chunks).toString('utf8') };
        };
        const next = this.queue.catch(() => undefined).then(work);
        this.queue = next.catch(() => undefined);
        return next;
    }
    async initialize() {
        if (!this.initialized)
            this.initialized = (async () => {
                const { response, html } = await this.wire(this.origin + '/robots.txt', 'GET');
                if (response.status === 404 || response.status === 410)
                    return;
                if (!response.ok)
                    throw new Error(`ROBOTS_UNAVAILABLE_HTTP_${response.status}`);
                if (/<html[\s>]/i.test(html))
                    throw new Error('ROBOTS_RETURNED_HTML');
                const parsed = robotRules(html);
                this.rules = parsed.rules;
                this.crawlDelay = parsed.delay;
            })();
        return this.initialized;
    }
    async request(url, method = "GET", body, redirects = 0) {
        this.safe(url);
        await this.initialize();
        if (!allowed(this.rules, url))
            throw new Error(`ROBOTS_DISALLOWED: ${url}`);
        if (redirects > 5)
            throw new Error('TOO_MANY_REDIRECTS');
        const key = createHash('sha256').update(`${method}|${url}|${body?.toString() ?? ''}`).digest('hex');
        const file = join(this.options.cacheDir, key + '.json');
        // Only successful GETs are cached; POST filters may carry server session state.
        if (method === 'GET' && this.options.cacheHours > 0) {
            try {
                const cached = JSON.parse(await readFile(file, 'utf8'));
                if (typeof cached.html === 'string' && cached.html.length <= 8_000_000 && Date.now() - cached.at >= 0 && Date.now() - cached.at < this.options.cacheHours * 3600000) {
                    this.safe(cached.url);
                    if (allowed(this.rules, cached.url)) {
                        this.options.onStatus?.(`Cache: ${url}`);
                        return { html: cached.html, url: cached.url, cached: true };
                    }
                }
            }
            catch { /* missing or corrupt cache: fetch fresh */ }
        }
        let last;
        for (let attempt = 0; attempt <= this.options.retries; attempt++) {
            try {
                const { response, html } = await this.wire(url, method, body);
                if (response.status >= 300 && response.status < 400) {
                    const location = response.headers.get('location');
                    if (!location)
                        throw new Error('REDIRECT_WITHOUT_LOCATION');
                    const to = new URL(location, url).href;
                    this.safe(to);
                    const nextMethod = response.status === 303 || ([301, 302].includes(response.status) && method === 'POST') ? 'GET' : method;
                    return this.request(to, nextMethod, nextMethod === 'POST' ? body : undefined, redirects + 1);
                }
                if (response.status === 429 || response.status >= 500) {
                    if (attempt < this.options.retries) {
                        const delay = retryDelay(response.headers.get('retry-after'), attempt);
                        if (delay > 120000)
                            throw new Error('RETRY_AFTER_TOO_LONG');
                        this.options.onStatus?.(`HTTP ${response.status}, ponowienie ${attempt + 1}/${this.options.retries}, pauza ${delay}ms`);
                        await sleep(delay);
                        continue;
                    }
                }
                if (!response.ok)
                    throw new Error(`HTTP_${response.status}: ${url}`);
                const ct = response.headers.get('content-type') ?? '';
                if (ct && !/html|text\/plain/i.test(ct))
                    throw new Error(`UNEXPECTED_CONTENT_TYPE: ${ct}`);
                if (/<!--login-->|id=["']loginContainer|Ups\.\.\. sta/.test(html.slice(0, 1000)))
                    throw new Error('ERROR_OR_LOGIN_PAGE');
                if (method === 'GET') {
                    await mkdir(this.options.cacheDir, { recursive: true });
                    await writeFile(file, JSON.stringify({ at: Date.now(), html, url }));
                }
                return { html, url, cached: false };
            }
            catch (error) {
                last = error;
                if (error instanceof Error && /HTTP_|ROBOTS_|RETRY_AFTER_|URL_NOT_ALLOWED|CONTENT_TYPE|ERROR_OR_LOGIN|RESPONSE_TOO_LARGE/.test(error.message))
                    throw error;
                if (attempt < this.options.retries) {
                    this.options.onStatus?.(`Blad sieci, ponowienie ${attempt + 1}/${this.options.retries}: ${String(error)}`);
                    await sleep(1000 * 2 ** attempt);
                }
            }
        }
        throw last;
    }
}
//# sourceMappingURL=http.js.map