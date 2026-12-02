import { Language } from "./plan.model";

export const PREFERENCES_STORAGE_KEY = "grzybdev.user-preferences.v1";
export const INTERESTS = ["muzyka", "sport", "warsztaty", "teatr", "film", "wystawa", "rozrywka", "spotkanie", "konferencja", "inne"] as const;
export type Interest = (typeof INTERESTS)[number];
export type TextSize = "standard" | "large";

export interface AppearancePreferences {
  textSize: TextSize;
  highContrast: boolean;
  // Retained for compatibility with version 1 preferences; no longer enabled.
  simpleLayout: false;
}

export interface UserPreferences {
  version: 1;
  language: Language;
  interests: Interest[];
  appearance: AppearancePreferences;
}

export function defaultPreferences(): UserPreferences {
  return {
    version: 1,
    language: "pl",
    interests: [],
    appearance: {
      textSize: "standard",
      highContrast: false,
      simpleLayout: false,
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isInterest(value: unknown): value is Interest {
  return INTERESTS.some((interest) => interest === value);
}

// Storage is untrusted input. Rebuild the object instead of asserting its type.
export function parsePreferences(raw: string | null): UserPreferences | null {
  if (raw === null) return null;

  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value) || value["version"] !== 1) return null;

    const language = value["language"];
    const interests = value["interests"];
    const appearance = value["appearance"];

    if (language !== "pl" && language !== "en" && language !== "ua")
      return null;
    if (!Array.isArray(interests) || !interests.every(isInterest)) return null;
    if (!isRecord(appearance)) return null;

    // Migrate the removed 150% option to the largest supported size.
    const storedTextSize = appearance["textSize"];
    const textSize = storedTextSize === "extra-large" ? "large" : storedTextSize;
    const highContrast = appearance["highContrast"];
    const simpleLayout = appearance["simpleLayout"];

    if (
      textSize !== "standard" &&
      textSize !== "large"
    ) {
      return null;
    }
    if (
      typeof highContrast !== "boolean" ||
      typeof simpleLayout !== "boolean"
    ) {
      return null;
    }

    return {
      version: 1,
      language,
      interests: [...new Set(interests)],
      appearance: { textSize, highContrast, simpleLayout: false },
    };
  } catch {
    return null;
  }
}

export function interestsChanged(
  previous: UserPreferences | null,
  next: UserPreferences,
): boolean {
  if (previous === null) return false;
  return (
    previous.interests.length !== next.interests.length ||
    previous.interests.some((interest) => !next.interests.includes(interest))
  );
}
