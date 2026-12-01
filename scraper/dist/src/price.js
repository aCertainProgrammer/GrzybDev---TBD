import { clean, fold } from "./dates.js";
function amount(text) { const n = Number(text.replace(',', '.')); return Number.isFinite(n) && n >= 0 ? n : null; }
export function parsePrice(text, dedicated = false) {
    const raw = clean(text), s = fold(raw);
    if (!raw)
        return { amount_pln: null, display: "brak danych" };
    if (/^(?:bezplatn|wstep (?:wolny|bezplatny)|za darmo|darmow)/.test(s))
        return { amount_pln: 0, display: "Bezp\u0142atne" };
    if (/\bod\s+\d|\d\s*[-\u2013\u2014]\s*\d/.test(s))
        return { amount_pln: null, display: raw };
    const normal = /(\d+(?:[,.]\d{1,2})?)\s*(?:zl|pln)\s*(?:bilet\s+)?normaln/.exec(s) ?? /normaln[a-z]*\s*:?\s*(\d+(?:[,.]\d{1,2})?)\s*(?:zl|pln)/.exec(s);
    if (normal)
        return { amount_pln: amount(normal[1]), display: raw };
    const exact = new RegExp(`^(\\d+(?:[,.]\\d{1,2})?)\\s*(?:zl|pln)${dedicated ? '?' : ''}$`).exec(s);
    if (exact) {
        const n = amount(exact[1]);
        return { amount_pln: n, display: `${n} z\u0142` };
    }
    return { amount_pln: null, display: raw };
}
export function priceFrom(raw) {
    const sec = raw.sections.find(s => /^wstep\b/.test(fold(s.label)));
    const label = fold(sec?.label ?? ''), paid = /platny|platne|biletowany/.test(label) && !/bezplat/.test(label);
    if (/bezplat|wstep wolny/.test(label))
        return { cost: { amount_pln: 0, display: "Bezp\u0142atne" }, source: "sidebar" };
    const content = (sec?.content ?? '').replace(/Kup bilet/gi, '').trim();
    if (content)
        return { cost: parsePrice(content, true), source: "sidebar" };
    const lines = raw.description.split('\n');
    const priceIndex = lines.findIndex(l => /^(?:cena|wstep|bilety|wpisowe)\s*:/i.test(fold(l)));
    const priceLine = priceIndex >= 0 ? lines[priceIndex] : undefined;
    if (priceLine) {
        const inline = priceLine.replace(/^[^:]+:/, '').trim();
        const next = lines[priceIndex + 1] ?? '';
        const value = inline || (/(?:\d|bezplat|darmow|wstep wolny)/i.test(fold(next)) ? next : '');
        const cost = parsePrice(value);
        if (!(paid && cost.amount_pln === 0))
            return { cost, source: "description" };
    }
    return { cost: { amount_pln: null, display: paid ? "P\u0142atne - cena nieznana" : "brak danych" }, source: sec ? "sidebar" : "unknown" };
}
//# sourceMappingURL=price.js.map