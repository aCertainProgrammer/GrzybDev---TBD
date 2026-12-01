import { Injectable, signal, effect } from "@angular/core";
import { Language } from "../models/plan.model";
const words = {
  title: ["Gdańsk na dziś", "Gdańsk today", "Гданськ сьогодні"],
  senior: [
    "Tryb uproszczony / Duży tekst",
    "Simple mode / Large text",
    "Спрощений режим / Великий текст",
  ],
  missing: ["brak danych", "no data", "немає даних"],
  yes: ["Tak", "Yes", "Так"],
  no: ["Nie", "No", "Ні"],
  form: ["Zaplanuj dzień", "Plan your day", "Плануйте день"],
  start: ["Skąd ruszasz?", "Starting point", "Звідки вирушаєте?"],
  from: ["Od", "From", "Від"],
  to: ["Do", "To", "До"],
  budget: ["Budżet (PLN)", "Budget (PLN)", "Бюджет (PLN)"],
  tags: ["Zainteresowania", "Interests", "Інтереси"],
  sport: ["Sport", "Sport", "Спорт"],
  music: ["Muzyka", "Music", "Музика"],
  workshops: ["Warsztaty", "Workshops", "Майстер-класи"],
  stairs: ["Unikaj schodów", "Avoid stairs", "Уникайте сходів"],
  transfers: ["Unikaj przesiadek", "Avoid transfers", "Без пересадок"],
  stroller: ["Dla wózków", "Stroller friendly", "Для візочків"],
  loop: ["Pętla indukcyjna", "Hearing loop", "Індукційна петля"],
  indoor: ["Tylko pod dachem", "Indoors only", "Лише в приміщенні"],
  submit: ["Ułóż plan", "Create plan", "Створити план"],
  loading: ["Ładowanie…", "Loading…", "Завантаження…"],
  error: [
    "Nie udało się pobrać planu",
    "Could not load plan",
    "Не вдалося завантажити план",
  ],
  invalid: [
    "Sprawdź godziny i budżet",
    "Check hours and budget",
    "Перевірте час і бюджет",
  ],
  plan: ["Twój plan", "Your plan", "Ваш план"],
  map: ["Mapa aktywności", "Activity map", "Карта активностей"],
  activity: ["Aktywność", "Activity", "Активність"],
  transit: ["Dojazd", "Transit", "Проїзд"],
  break: ["Przerwa", "Break", "Перерва"],
  source: ["Źródło", "Source", "Джерело"],
  alternative: ["Pokaż Plan B", "Show plan B", "Показати план Б"],
  nearby: ["Coś bliżej", "Something closer", "Щось ближче"],
  early: ["Bez wieczoru", "No evening", "Без вечора"],
  weather: [
    "Polecamy aktywności pod dachem lub Plan B",
    "Consider indoor activities or plan B",
    "Радимо заходи в приміщенні або план Б",
  ],
  elevator: ["Winda", "Lift", "Ліфт"],
  toilet: ["Dostępna toaleta", "Accessible toilet", "Доступний туалет"],
  stepfree: ["Bez schodów", "Step-free access", "Без сходів"],
  demo: [
    "DEMO – przykładowe, niezweryfikowane wydarzenia i pogoda.",
    "DEMO – unverified sample events and weather.",
    "ДЕМО – неперевірені приклади подій і погоди.",
  ],
  empty: [
    "Brak pasujących aktywności",
    "No matching activities",
    "Немає відповідних заходів",
  ],
  cost: ["Koszt", "Cost", "Вартість"],
  distance: ["Odległość", "Distance", "Відстань"],
  duration: ["Czas (min)", "Duration (min)", "Час (хв)"],
  unknown: [
    "Nie wszystkie ceny są znane",
    "Some prices are unknown",
    "Не всі ціни відомі",
  ],
  line: ["Linia", "Line", "Лінія"],
  changes: ["Przesiadki", "Transfers", "Пересадки"],
  showmap: ["Pokaż na mapie", "Show on map", "Показати на карті"],
  date: ["Data", "Date", "Дата"],
} as const;
export type TranslationKey = keyof typeof words;
@Injectable({ providedIn: "root" })
export class AccessibilityService {
  readonly senior = signal(false);
  readonly language = signal<Language>("pl");
  constructor() {
    effect(() => {
      document.documentElement.classList.toggle("senior", this.senior());
      document.documentElement.lang =
        this.language() === "ua" ? "uk" : this.language();
    });
  }
  t(key: TranslationKey): string {
    return words[key][{ pl: 0, en: 1, ua: 2 }[this.language()]];
  }
  value(value: string | number | boolean | null): string {
    return value === null
      ? this.t("missing")
      : typeof value === "boolean"
        ? this.t(value ? "yes" : "no")
        : String(value);
  }
}
