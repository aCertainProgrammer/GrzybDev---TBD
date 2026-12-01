import {
  PREFERENCES_STORAGE_KEY,
  UserPreferences,
  parsePreferences,
} from "../models/user-preferences.model";

export interface PreferencesStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface PreferencesReadResult {
  preferences: UserPreferences | null;
  readable: boolean;
}

export function readPreferences(
  storage: PreferencesStorage | null,
): PreferencesReadResult {
  if (storage === null) return { preferences: null, readable: false };
  try {
    return {
      preferences: parsePreferences(storage.getItem(PREFERENCES_STORAGE_KEY)),
      readable: true,
    };
  } catch {
    return { preferences: null, readable: false };
  }
}

export function writePreferences(
  storage: PreferencesStorage | null,
  preferences: UserPreferences,
): boolean {
  if (storage === null) return false;
  try {
    storage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(preferences));
    return true;
  } catch {
    // SecurityError and quota errors must not block access to the application.
    return false;
  }
}
