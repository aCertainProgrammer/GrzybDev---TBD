import { DOCUMENT } from "@angular/common";
import { Injectable, computed, inject, signal } from "@angular/core";
import { Language } from "../models/plan.model";
import {
  AppearancePreferences,
  AppearancePreset,
  Interest,
  UserPreferences,
  appearancePreset,
  defaultPreferences,
  interestsChanged,
} from "../models/user-preferences.model";
import {
  PreferencesStorage,
  readPreferences,
  writePreferences,
} from "../utils/preferences-storage";

@Injectable({ providedIn: "root" })
export class UserPreferencesService {
  private readonly document = inject(DOCUMENT);
  private readonly storage = this.getStorage();
  private readonly savedState = signal<UserPreferences | null>(null);
  private readonly draftState = signal<UserPreferences | null>(null);
  private readonly defaults = defaultPreferences();

  readonly saved = this.savedState.asReadonly();
  readonly completed = computed(() => this.savedState() !== null);
  readonly onboardingOpen = computed(
    () => !this.completed() || this.draftState() !== null,
  );
  readonly active = computed(
    () => this.draftState() ?? this.savedState() ?? this.defaults,
  );
  readonly sessionOnly = signal(false);

  constructor() {
    // Read synchronously before AppComponent chooses onboarding vs. planner.
    const loaded = readPreferences(this.storage);
    this.savedState.set(loaded.preferences);
    this.sessionOnly.set(!loaded.readable);
    if (loaded.preferences === null) this.draftState.set(defaultPreferences());
  }

  open(): void {
    this.draftState.set(structuredClone(this.savedState() ?? this.defaults));
  }

  cancel(): void {
    if (this.completed()) this.draftState.set(null);
  }

  setLanguage(language: Language): void {
    const next = { ...this.active(), language };
    if (this.onboardingOpen()) {
      this.draftState.set(next);
    } else {
      this.savedState.set(next);
      this.persist(next);
    }
  }

  setAppearance(change: Partial<AppearancePreferences>): void {
    const draft = this.draftState();
    if (draft === null) return;
    this.draftState.set({
      ...draft,
      appearance: { ...draft.appearance, ...change },
    });
  }

  setPreset(preset: AppearancePreset): void {
    this.setAppearance(appearancePreset(preset));
  }

  toggleInterest(interest: Interest): void {
    const draft = this.draftState();
    if (draft === null) return;
    this.draftState.set({
      ...draft,
      interests: draft.interests.includes(interest)
        ? draft.interests.filter((value) => value !== interest)
        : [...draft.interests, interest],
    });
  }

  clearInterests(): void {
    const draft = this.draftState();
    if (draft !== null) this.draftState.set({ ...draft, interests: [] });
  }

  resetDraft(): void {
    if (this.onboardingOpen()) {
      this.draftState.set({
        ...defaultPreferences(),
        language: this.active().language,
      });
    }
  }

  // Returns whether an already displayed plan needs invalidating.
  save(): boolean {
    const draft = this.draftState();
    if (draft === null) return false;
    const next = structuredClone(draft);
    const changed = interestsChanged(this.savedState(), next);
    this.savedState.set(next);
    this.draftState.set(null);
    this.persist(next);
    return changed;
  }

  private persist(value: UserPreferences): void {
    this.sessionOnly.set(!writePreferences(this.storage, value));
  }

  private getStorage(): PreferencesStorage | null {
    try {
      // Accessing the property itself can throw when storage is disabled.
      return this.document.defaultView?.localStorage ?? null;
    } catch {
      return null;
    }
  }
}
