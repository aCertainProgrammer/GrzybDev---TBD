import { clean, fold } from "./dates.js";
export const GDANSK_DISTRICTS = [
    "Anio\u0142ki", "Br\u0119towo", "Brze\u017ano", "Che\u0142m", "Jasie\u0144", "Kokoszki", "Krakowiec-G\u00f3rki Zachodnie", "Letnica", "Matarnia", "M\u0142yniska", "Nowy Port", "Oliwa", "Olszynka", "Orunia G\u00f3rna-Gda\u0144sk Po\u0142udnie", "Orunia-\u015aw. Wojciech-Lipce", "Osowa", "Piecki-Migowo", "Przer\u00f3bka", "Przymorze Ma\u0142e", "Przymorze Wielkie", "Rudniki", "Siedlce", "Stogi", "Strzy\u017ca", "Suchanino", "\u015ar\u00f3dmie\u015bcie", "Uje\u015bcisko-\u0141ostowice", "VII Dw\u00f3r", "Wrzeszcz Dolny", "Wrzeszcz G\u00f3rny", "Wyspa Sobieszewska", "Wzg\u00f3rze Mickiewicza", "Zaspa-M\u0142yniec", "Zaspa-Rozstaje", "\u017babianka-Wejhera-Jelitkowo-Tysi\u0105clecia",
];
const key = (s) => fold(s).replace(/[^a-z0-9]/g, "");
const districtMap = new Map(GDANSK_DISTRICTS.map(d => [key(d), d]));
const aliases = { morena: "Piecki-Migowo", jasien: "Jasie\u0144", srodmiescie: "\u015ar\u00f3dmie\u015bcie", zabianka: GDANSK_DISTRICTS[34], jelitkowo: GDANSK_DISTRICTS[34], sobieszewo: "Wyspa Sobieszewska", ujescisko: "Uje\u015bcisko-\u0141ostowice", lostowice: "Uje\u015bcisko-\u0141ostowice" };
for (const [a, d] of Object.entries(aliases))
    districtMap.set(a, d);
// Ambiguous broad tags remain broad labels; never pick an arbitrary subdistrict.
for (const d of ["Wrzeszcz", "Zaspa", "Przymorze", "Orunia"])
    districtMap.set(key(d), d);
export function districtFromTags(tags) {
    for (const tag of tags) {
        const d = districtMap.get(key(tag));
        if (d)
            return d;
    }
    return null;
}
export function splitPlace(place) {
    const p = clean(place);
    if (!p)
        return { name: null, address: null };
    const isAddress = /(?:\b(?:ul\.|al\.|aleja|plac|pl\.)\s+|[\p{L}][\p{L}\s.\-]*\s+\d+[a-z]?(?:\/\d+[a-z]?)?(?:\s*[,;]|\s*$))/iu.test(p);
    return isAddress ? { name: null, address: p } : { name: p, address: null };
}
export function coordinates(scripts, sourceId) {
    const candidates = [];
    for (const script of scripts) {
        // Map initialization must belong to this event. Do not use global fallback position.
        const normalized = script.replace(/[\u00a0\u202f\s]/g, "");
        if (!normalized.includes(`pokazMape_${sourceId}`) && !normalized.includes(`mapa_${sourceId}`))
            continue;
        const lat = /\blokalizacjaLat\s*:\s*(-?\d+(?:\.\d+)?)/.exec(script);
        const lng = /\blokalizacjaLng\s*:\s*(-?\d+(?:\.\d+)?)/.exec(script);
        if (lat && lng && Math.abs(+lat[1]) <= 90 && Math.abs(+lng[1]) <= 180)
            candidates.push({ lat: +lat[1], lng: +lng[1] });
    }
    const unique = [...new Map(candidates.map(x => [`${x.lat},${x.lng}`, x])).values()];
    return unique.length === 1 ? unique[0] : { lat: null, lng: null };
}
const outside = /(?:^|[^a-z])(?:sopot|sopocie|gdynia|gdyni|pruszcz\s+gdanski|rumia|reda|zukowo|wejherowo|tczew|warszawa|krakow|poznan|lodz|wroclaw|torun|elblag)(?:$|[^a-z])/;
export function resolveLocation(place, district, gps, venues) {
    const parts = splitPlace(place), location = { ...parts, district, ...gps };
    const text = fold(clean(place));
    const sources = [];
    if (!parts.name && !parts.address && gps.lat === null)
        return { location, accepted: false, reason: "MISSING_LOCATION", sources };
    if (outside.test(text))
        return { location, accepted: false, reason: "OUTSIDE_GDANSK", sources };
    if (/(?:^|\W)gdansk(?:u|iem)?(?:\W|$)/.test(text)) {
        sources.push("explicit_city");
        return { location, accepted: true, reason: "", sources };
    }
    if (district && districtFromTags([district])) {
        sources.push("listing_district");
        return { location, accepted: true, reason: "", sources };
    }
    const venue = venues.find(v => v.aliases.some(a => key(a) === key(place ?? "")));
    if (venue && fold(venue.city) === "gdansk") {
        if (!location.address && venue.address)
            location.address = venue.address;
        sources.push(`venue_registry:${venue.source}`);
        return { location, accepted: true, reason: "", sources };
    }
    // Coordinates alone are NOT a proof of city without an administrative polygon.
    return { location, accepted: false, reason: "CITY_UNCONFIRMED", sources };
}
//# sourceMappingURL=location.js.map