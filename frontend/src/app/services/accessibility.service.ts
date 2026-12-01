import { DOCUMENT } from "@angular/common";
import { Injectable, computed, effect, inject } from "@angular/core";
import { TranslationKey, words } from "../i18n/translations";
import { UserPreferences } from "../models/user-preferences.model";
import { UserPreferencesService } from "./user-preferences.service";

export type { TranslationKey } from "../i18n/translations";

@Injectable({ providedIn: "root" })
export class AccessibilityService {
  private readonly document = inject(DOCUMENT);
  private readonly preferences = inject(UserPreferencesService);
  readonly language = computed(() => this.preferences.active().language);

  constructor() {
    this.apply(this.preferences.active());
    effect(() => this.apply(this.preferences.active()));
  }

  t(key: TranslationKey): string {
    const index = { pl: 0, en: 1, ua: 2 }[this.language()];
    return words[key][index];
  }

  value(value: string | number | boolean | null): string {
    if (value === null) return this.t("missing");
    if (typeof value === "boolean") return this.t(value ? "yes" : "no");
    return String(value);
  }

  private apply(preferences: UserPreferences): void {
    const root = this.document.documentElement;
    root.lang = preferences.language === "ua" ? "uk" : preferences.language;
    root.dataset["textSize"] = preferences.appearance.textSize;
    root.classList.toggle("high-contrast", preferences.appearance.highContrast);
    root.classList.toggle("simple-layout", preferences.appearance.simpleLayout);
    root.classList.remove("senior");
  }
}
