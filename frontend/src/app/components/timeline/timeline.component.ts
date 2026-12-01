import { Component, inject, signal } from "@angular/core";
import { AccessibilityService } from "../../services/accessibility.service";
import { PlanStoreService } from "../../services/plan-store.service";
@Component({
  selector: "app-timeline",
  standalone: true,
  template: `<section aria-live="polite">
    <h2>{{ a.t("plan") }}</h2>
    @if (store.loading()) {
      <p role="status">{{ a.t("loading") }}</p>
    }
    @if (store.error(); as message) {
      <p role="alert">{{ message }}</p>
    }
    @if (store.planSignal(); as plan) {
      <div class="panel">
        @if (plan.weather.condition || plan.weather.temperature_c !== null || (plan.weather.description && plan.weather.description !== "brak danych")) {
          <p>
            {{ plan.weather.description === "brak danych" ? plan.weather.condition : (plan.weather.description || plan.weather.condition) }}
            @if (plan.weather.temperature_c !== null) { {{ plan.weather.temperature_c }} °C }
          </p>
        }
        @if (plan.weather.indoor_recommended || hasAlternative()) {
          <p>{{ a.t("weather") }}</p>
        }
        <p>
          {{ a.t(plan.summary.has_unknown_prices ? "knownCost" : "cost") }}: {{ a.value(plan.summary.estimated_cost_pln) }} PLN
          · {{ a.t("duration") }}: {{ plan.summary.total_duration_minutes }}
        </p>
        @if (plan.summary.has_unknown_prices) {
          <p>{{ a.t("unknown") }}</p>
        }
        <div class="chips">
          <button [disabled]="store.loading()" (click)="store.modify('early')">
            {{ a.t("early") }}</button
          ><button
            [disabled]="store.loading()"
            (click)="store.modify('indoor')"
          >
            {{ a.t("indoor") }}
          </button>
        </div>
      </div>
      @for (step of plan.timeline; track step.id) {
        <article
          class="panel step"
          [class.activity]="step.type === 'activity'"
          [class.transit]="step.type === 'transit'"
          [class.break]="step.type === 'break'"
          [class.selected]="store.selectedStepId() === step.id"
        >
          <strong
            >{{ step.start_time }} – {{ step.end_time }} ·
            {{ a.t(step.type) }}</strong
          >
          @switch (step.type) {
            @case ("activity") {
              <h3>{{ step.title }}</h3>
              <p>
                {{ a.value(step.category) }} · {{ a.value(step.description) }}
              </p>
              <p>
                {{ a.value(step.location.name) }} ·
                {{ a.value(step.location.address) }} ·
                {{ a.value(step.location.district) }}
              </p>
              <p>
                {{ a.t("distance") }}:
                {{ a.value(step.location.distance_from_start_km) }}
                @if (step.location.distance_from_start_km !== null) {
                  km
                }
              </p>
              <p>
                {{ a.t("cost") }}:
                @if (step.cost.amount_pln === null) {
                  {{ a.value(step.cost.display) }}
                } @else {
                  {{ step.cost.amount_pln }} PLN ·
                  {{ a.value(step.cost.display) }}
                }
              </p>
              <p>{{ a.t("indoor") }}: {{ a.value(step.is_indoor) }}</p>
              <div class="chips">
                <span
                  >↗ {{ a.t("stepfree") }}:
                  {{ a.value(step.accessibility.step_free_access) }}</span
                ><span
                  >↕ {{ a.t("elevator") }}:
                  {{ a.value(step.accessibility.elevator) }}</span
                ><span
                  >WC {{ a.t("toilet") }}:
                  {{ a.value(step.accessibility.accessible_toilet) }}</span
                ><span
                  >◉ {{ a.t("loop") }}:
                  {{ a.value(step.accessibility.induction_loop) }}</span
                >
              </div>
              <p>
                {{ a.t("source") }}:
                <a
                  [href]="step.source.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  >{{ step.source.name || step.source.url }}</a
                >
              </p>
              @if (step.location.lat !== null && step.location.lng !== null) {
                <button
                  [attr.aria-pressed]="store.selectedStepId() === step.id"
                  (click)="store.selectedStepId.set(step.id)"
                >
                  {{ a.t("showmap") }}
                </button>
              } @else {
                <p>{{ a.t("map") }}: {{ a.t("missing") }}</p>
              }
              @if (step.plan_b; as alternative) {
                <div class="alternative">
                  <button
                    [attr.aria-expanded]="expanded().includes(step.id)"
                    (click)="toggle(step.id)"
                  >
                    {{ a.t("alternative") }}
                  </button>
                  @if (expanded().includes(step.id)) {
                    <h4>{{ alternative.title }}</h4>
                    <p>{{ a.value(alternative.reason) }}</p>
                    <p>
                      {{ a.value(alternative.location_name) }} ·
                      {{ a.value(alternative.cost_display) }}
                    </p>
                    <a
                      [href]="alternative.source_url"
                      target="_blank"
                      rel="noopener noreferrer"
                      >{{ a.t("source") }}: {{ alternative.source_url }}</a
                    >
                  }
                </div>
              }
            }
            @case ("transit") {
              <p>
                {{ a.value(step.mode) }} · {{ a.t("line") }}
                {{ a.value(step.line) }}
              </p>
              <p>{{ a.value(step.from_stop) }} → {{ a.value(step.to_stop) }}</p>
              <p>
                {{ a.t("changes") }}: {{ a.value(step.transfers) }} ·
                {{ a.t("duration") }}: {{ a.value(step.duration_minutes) }}
              </p>
            }
            @case ("break") {
              <p>{{ a.value(step.note) }}</p>
            }
          }
        </article>
      } @empty {
        <p>{{ a.t("empty") }}</p>
      }
    }
  </section>`,
})
export class TimelineComponent {
  readonly a = inject(AccessibilityService);
  readonly store = inject(PlanStoreService);
  readonly expanded = signal<string[]>([]);
  hasAlternative() {
    return this.store.activities().some((s) => s.plan_b !== null);
  }
  toggle(id: string) {
    this.expanded.update((v) =>
      v.includes(id) ? v.filter((x) => x !== id) : [...v, id],
    );
  }
}
