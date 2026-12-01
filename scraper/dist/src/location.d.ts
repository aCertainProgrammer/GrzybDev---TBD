import type { Location, Venue } from "./types.js";
export declare const GDANSK_DISTRICTS: readonly ["Aniołki", "Brętowo", "Brzeźno", "Chełm", "Jasień", "Kokoszki", "Krakowiec-Górki Zachodnie", "Letnica", "Matarnia", "Młyniska", "Nowy Port", "Oliwa", "Olszynka", "Orunia Górna-Gdańsk Południe", "Orunia-Św. Wojciech-Lipce", "Osowa", "Piecki-Migowo", "Przeróbka", "Przymorze Małe", "Przymorze Wielkie", "Rudniki", "Siedlce", "Stogi", "Strzyża", "Suchanino", "Śródmieście", "Ujeścisko-Łostowice", "VII Dwór", "Wrzeszcz Dolny", "Wrzeszcz Górny", "Wyspa Sobieszewska", "Wzgórze Mickiewicza", "Zaspa-Młyniec", "Zaspa-Rozstaje", "Żabianka-Wejhera-Jelitkowo-Tysiąclecia"];
export declare function districtFromTags(tags: string[]): string | null;
export declare function splitPlace(place: string | null): Pick<Location, "name" | "address">;
export declare function coordinates(scripts: string[], sourceId: string): {
    lat: number | null;
    lng: number | null;
};
export declare function resolveLocation(place: string | null, district: string | null, gps: {
    lat: number | null;
    lng: number | null;
}, venues: Venue[]): {
    location: Location;
    accepted: boolean;
    reason: string;
    sources: string[];
};
