import { Component, inject, signal } from "@angular/core";
import {
  AccessibilityService,
  TranslationKey,
} from "../../services/accessibility.service";
import { PlanStoreService } from "../../services/plan-store.service";
import { AccessibilityNeeds } from "../../models/plan.model";
@Component({
  selector: "app-planner-form",
  standalone: true,
  template: `<form class="panel" (submit)="submit($event)">
    <h2>{{ a.t("form") }}</h2>
    <label
      >{{ a.t("start")
      }}<input
        required
        [value]="query()"
        (input)="query.set(readInput($event))" /></label
    ><label
      >{{ a.t("date")
      }}<input
        type="date"
        required
        [value]="date()"
        (input)="date.set(readInput($event))"
    /></label>
    <div class="pair">
      <label
        >{{ a.t("from")
        }}<input
          type="time"
          required
          [value]="start()"
          (input)="start.set(readInput($event))" /></label
      ><label
        >{{ a.t("to")
        }}<input
          type="time"
          required
          [value]="end()"
          (input)="end.set(readInput($event))"
      /></label>
    </div>
    <label
      >{{ a.t("budget")
      }}<input
        type="number"
        min="0"
        required
        [value]="budget()"
        (input)="budget.set(readInput($event))" /></label
    ><button type="button" (click)="budget.set('0')">0 zł</button>
    <fieldset>
      <legend>{{ a.t("tags") }}</legend>
      @for (tag of tags; track tag.id) {
        <button
          type="button"
          [attr.aria-pressed]="selected().includes(tag.id)"
          (click)="toggle(tag.id)"
        >
          {{ a.t(tag.label) }}
        </button>
      }
    </fieldset>
    <fieldset>
      @for (need of needs; track need.id) {
        <label class="check"
          ><input
            type="checkbox"
            [checked]="access()[need.id]"
            (change)="setNeed(need.id, $event)"
          />{{ a.t(need.label) }}</label
        >
      }
      <label class="check"
        ><input
          type="checkbox"
          [checked]="indoor()"
          (change)="indoor.set(checked($event))"
        />{{ a.t("indoor") }}</label
      >
    </fieldset>
    @if (invalid()) {
      <p role="alert">{{ a.t("invalid") }}</p>
    }
    <button class="primary" type="submit" [disabled]="store.loading()">
      {{ a.t("submit") }}
    </button>
  </form>`,
})
export class PlannerFormComponent {
  readonly a = inject(AccessibilityService);
  readonly store = inject(PlanStoreService);
  readonly query = signal("Zaspa");
  readonly date = signal(
    new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(
      new Date(),
    ),
  );
  readonly start = signal("12:00");
  readonly end = signal("20:00");
  readonly budget = signal("50");
  readonly selected = signal<string[]>([]);
  readonly indoor = signal(false);
  readonly invalid = signal(false);
  readonly access = signal<AccessibilityNeeds>({
    avoid_stairs: false,
    avoid_transfers: false,
    stroller_friendly: false,
    induction_loop: false,
  });
  readonly tags: { id: string; label: TranslationKey }[] = [
    { id: "muzyka", label: "music" },
    { id: "sport", label: "sport" },
    { id: "warsztaty", label: "workshops" },
  ];
  readonly needs: { id: keyof AccessibilityNeeds; label: TranslationKey }[] = [
    { id: "avoid_stairs", label: "stairs" },
    { id: "avoid_transfers", label: "transfers" },
    { id: "stroller_friendly", label: "stroller" },
    { id: "induction_loop", label: "loop" },
  ];
  readInput(e: Event) {
    return (e.target as HTMLInputElement).value;
  }
  checked(e: Event) {
    return (e.target as HTMLInputElement).checked;
  }
  setNeed(id: keyof AccessibilityNeeds, e: Event) {
    this.access.update((v) => ({ ...v, [id]: this.checked(e) }));
  }
  toggle(id: string) {
    this.selected.update((v) =>
      v.includes(id) ? v.filter((x) => x !== id) : [...v, id],
    );
  }
  submit(e: Event) {
    e.preventDefault();
    const budget = Number(this.budget());
    this.invalid.set(
      !this.query().trim() ||
        !this.date() ||
        !this.start() ||
        !this.end() ||
        this.start() >= this.end() ||
        !this.budget().trim() ||
        !Number.isFinite(budget) ||
        budget < 0,
    );
    if (this.invalid()) return;
    const zaspa = this.query().trim().toLowerCase() === "zaspa";
    void this.store.generate({
      user_context: {
        language: this.a.language(),
        start_location: {
          query: this.query().trim(),
          lat: zaspa ? 54.3912 : null,
          lng: zaspa ? 18.6041 : null,
        },
        date: this.date(),
        time_window: { start: this.start(), end: this.end() },
        budget_pln: budget,
        tags: this.selected(),
        accessibility_needs: this.access(),
        indoor_only: this.indoor(),
      },
    });
  }
}
