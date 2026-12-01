/** Explicit enrichment, separate from HTML extraction; no default campus coordinates.
 * Sources verified on 2026-12-01. Only exact street+number AND institution hints match.
 */
export const UG_VENUES = [
    { street: 'wita stwosza', number: '53', institution: /bibliotek/, city: 'Gda\u0144sk', source: 'https://ug.edu.pl/mapy/budynek/biblioteka-ug' },
    { street: 'wita stwosza', number: '51', institution: /neofilolog|wydzialu filolog/, city: 'Gda\u0144sk', source: 'https://ug.edu.pl/mapy/budynek/wydzial-filologiczny-neofilologia' },
    { street: 'bielanska', number: '5', institution: /muzeum\s+(?:ug|uniwersytetu gdanskiego)/, city: 'Gda\u0144sk', source: 'https://muzeum.ug.edu.pl/' },
];
//# sourceMappingURL=venues.js.map