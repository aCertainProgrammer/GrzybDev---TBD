import { Language } from "./plan.model";

export const PREFERENCES_STORAGE_KEY = "grzybdev.user-preferences.v1";
export const INTERESTS = ["muzyka", "sport", "warsztaty", "teatr", "film", "wystawa", "rozrywka", "spotkanie", "konferencja", "inne"] as const;
export type Interest = (typeof INTERESTS)[number];
export type TextSize = "standard" | "large" | "extra-large";
export type AppearancePreset = "standard" | "comfortable" | "simple";

export interface AppearancePreferences {
  textSize: TextSize;
  highContrast: boolean;
  simpleLayout: boolean;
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

export function appearancePreset(
  preset: AppearancePreset,
): AppearancePreferences {
  switch (preset) {
    case "standard":
      return { textSize: "standard", highContrast: false, simpleLayout: false };
    case "comfortable":
      return { textSize: "large", highContrast: false, simpleLayout: false };
    case "simple":
      return { textSize: "large", highContrast: true, simpleLayout: true };
  }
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

    const textSize = appearance["textSize"];
    const highContrast = appearance["highContrast"];
    const simpleLayout = appearance["simpleLayout"];

    if (
      textSize !== "standard" &&
      textSize !== "large" &&
      textSize !== "extra-large"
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
      appearance: { textSize, highContrast, simpleLayout },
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
