import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { Engine, RawDetail, RawListing } from "./types.js";

// One declarative selector plan, two interchangeable HTML backends.
// This small boundary avoids coupling the normalizer to a DOM library.
export interface Query {
  select?: string; next?: string; attr?: string; many?: boolean;
  lines?: boolean; fields?: Record<string, Query>;
}
interface Selection {
  find(selector: string): Selection; next(selector: string): Selection;
  first(): Selection; toArray(): unknown[]; attr(name: string): string | undefined;
  text(): string; clone(): Selection; remove(): Selection;
  replaceWith(text: string): Selection; append(text: string): Selection;
}
interface CheerioAPI { (element: unknown): Selection; root(): Selection }
const require = createRequire(import.meta.url);
const clean = (s: string) => s.replace(/[\u00a0\u202f\u200b]/g, " ").replace(/\s+/g, " ").trim();
const multiline = (s: string) => s.split(/\n+/).map(clean).filter(Boolean).join("\n");

const LISTING: Record<string, Query> = {
  cards: { select: "article.postbox-2__item", many: true, fields: {
    href: { select: ".postbox-2__title a", attr: "href" },
    aria: { select: ".postbox-2__title a", attr: "aria-label" },
    title: { select: ".postbox-2__title a" },
    datebox: { select: ".postbox-2__datebox" },
    place: { select: '.postbox-2__meta a[href*="maps/search/"]' },
    tags: { select: ".tagcloud a", many: true },
    amenities: { select: ".boxWydarzenia span", attr: "data-tippy-content", many: true },
    description: { select: ".postbox-2__text p", lines: true },
    classes: { attr: "class" },
  } },
  scripts: { select: "script:not([src])", many: true },
  countText: { select: '#lista-wydarzen-kontener [aria-live], [aria-live="assertive"]' },
  base: { select: "base[href]", attr: "href" },
  inputs: { select: "#fFiltry input[name]", many: true, fields: {
    name: { attr: "name" }, type: { attr: "type" }, value: { attr: "value" },
    checked: { attr: "checked" }, disabled: { attr: "disabled" },
  } },
  selects: { select: "#fFiltry select[name]", many: true, fields: {
    name: { attr: "name" }, value: { select: "option[selected]", attr: "value" },
  } },
};
const DETAIL: Record<string, Query> = {
  title: { select: "article .postbox__title" },
  description: { select: "article .postbox__text", lines: true },
  sections: { select: "aside .sidebar__widget-title", many: true, fields: {
    label: {}, content: { next: ".sidebar__widget-content", lines: true },
  } },
  nextDates: { select: "aside #listaDat li h6", many: true },
  place: { select: 'aside a[href*="maps/search/"]' },
  tags: { select: "article .tagcloud a", many: true },
  amenities: { select: "aside .fa-family, aside .fa-child, aside .fa-person, aside .fa-user-graduate, aside .fa-home, aside .fa-wheelchair, aside [class*='fa-wheelchair'], aside [class*='fa-house'], aside [class*='fa-umbrella']", attr: "class", many: true },
  scripts: { select: "script:not([src])", many: true },
  ogUrl: { select: 'meta[property="og:url"]', attr: "content" },
  gadresId: { select: "#gadres", attr: "data-id" },
};

export class HtmlExtractor {
  readonly engine: Engine;
  private load?: (html: string) => CheerioAPI;
  constructor(engine: Engine = "cheerio") {
    this.engine = engine;
    if (engine === "cheerio") {
      try {
        const module = require("cheerio") as { load?: (html: string) => CheerioAPI };
        if (typeof module.load !== "function") throw new Error("Missing cheerio.load");
        this.load = module.load;
      } catch (error) {
        throw new Error("Cheerio unavailable. Run npm install, or use --engine python with requirements-optional.txt", { cause: error });
      }
    }
  }
  extract(html: string, plan: Record<string, Query>): unknown {
    if (this.engine === "python") {
      const script = fileURLToPath(new URL("../../tools/dom_worker.py", import.meta.url));
      const result = spawnSync(process.env.PYTHON ?? "python3", [script], {
        input: JSON.stringify({ html, plan }), encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 30000,
      });
      if (result.error || result.status !== 0) throw new Error(`Python HTML engine failed: ${result.error?.message ?? result.stderr}`);
      return JSON.parse(result.stdout) as unknown;
    }
    const $ = this.load!(html);
    function field(scope: Selection, q: Query): unknown {
      let found = q.select ? scope.find(q.select) : scope;
      if (q.next) found = found.next(q.next);
      function value(node: Selection): unknown {
        if (q.fields) return fields(node, q.fields);
        if (q.attr) return node.attr(q.attr) ?? "";
        const copy = node.clone();
        copy.find("script,style,noscript").remove();
        // For script nodes themselves text() reads source, never executes it.
        copy.find("br").replaceWith("\n");
        copy.find("p,li,div,h1,h2,h3,h4,h5,h6,section,tr").append("\n");
        const text = copy.text();
        return q.lines ? multiline(text) : clean(text);
      }
      return q.many ? found.toArray().map((n) => value($(n))) : value(found.first());
    }
    function fields(scope: Selection, spec: Record<string, Query>): Record<string, unknown> {
      return Object.fromEntries(Object.entries(spec).map(([key, q]) => [key, field(scope, q)]));
    }
    return fields($.root(), plan);
  }
  listing(html: string): RawListing { return this.extract(html, LISTING) as RawListing; }
  detail(html: string): RawDetail { return this.extract(html, DETAIL) as RawDetail; }
}
