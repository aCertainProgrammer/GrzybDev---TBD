import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { AccessibilityNeeds } from '../../models/plan.model';
import { Interest } from '../../models/user-preferences.model';
import { AccessibilityService, TranslationKey } from '../../services/accessibility.service';
import { PlanStoreService } from '../../services/plan-store.service';
import { UserPreferencesService } from '../../services/user-preferences.service';
import { buildPlanRequest } from '../../utils/planner-request';

@Component({
  selector: 'app-planner-form',
  standalone: true,
  templateUrl: './planner-form.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlannerFormComponent {
  readonly a = inject(AccessibilityService);
  readonly store = inject(PlanStoreService);
  readonly preferences = inject(UserPreferencesService);
  readonly query = signal('Zaspa');
  readonly date = signal(new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Warsaw',
  }).format(new Date()));
  readonly start = signal('12:00');
  readonly end = signal('20:00');
  readonly budget = signal('50');
  readonly allowUnknownPrices = signal(false);
  readonly carAvailable = signal(false);
  readonly hasTransitPass = signal(false);
  readonly hasBikeOrScooter = signal(false);
  readonly indoor = signal(false);
  readonly invalid = signal(false);
  readonly access = signal<AccessibilityNeeds>({
    avoid_stairs: false,
    avoid_transfers: false,
    stroller_friendly: false,
    induction_loop: false,
  });
  readonly needs: readonly { id: keyof AccessibilityNeeds; label: TranslationKey }[] = [
    { id: 'avoid_stairs', label: 'stairs' },
    { id: 'avoid_transfers', label: 'transfers' },
    { id: 'stroller_friendly', label: 'stroller' },
    { id: 'induction_loop', label: 'loop' },
  ];
  readonly interestLabels: Record<Interest, TranslationKey> = {
    muzyka: 'music',
    sport: 'sport',
    warsztaty: 'workshops',
  };

  constructor() {
    const context = this.store.lastRequest()?.user_context;
    if (!context) return;
    this.query.set(context.start_location.query);
    this.date.set(context.date);
    this.start.set(context.time_window.start);
    this.end.set(context.time_window.end);
    this.budget.set(String(context.budget_pln));
    this.carAvailable.set(context.car_available);
    this.hasTransitPass.set(context.has_transit_pass);
    this.hasBikeOrScooter.set(context.has_bike_or_scooter);
    this.indoor.set(context.indoor_only);
    this.allowUnknownPrices.set(this.store.lastRequest()?.planner_options?.allow_unknown_event_prices === true);
    this.access.set({ ...context.accessibility_needs });
  }

  readInput(event: Event): string {
    return event.target instanceof HTMLInputElement ? event.target.value : '';
  }

  checked(event: Event): boolean {
    return event.target instanceof HTMLInputElement && event.target.checked;
  }

  setNeed(id: keyof AccessibilityNeeds, event: Event): void {
    this.access.update(value => ({ ...value, [id]: this.checked(event) }));
  }

  submit(event: Event): void {
    event.preventDefault();
    const request = buildPlanRequest({
      query: this.query(),
      date: this.date(),
      start: this.start(),
      end: this.end(),
      budget: this.budget(),
      accessibilityNeeds: this.access(),
      carAvailable: this.carAvailable(),
      hasTransitPass: this.hasTransitPass(),
      hasBikeOrScooter: this.hasBikeOrScooter(),
      indoorOnly: this.indoor(),
      allowUnknownPrices: this.allowUnknownPrices(),
    }, this.preferences.active());
    this.invalid.set(request === null);
    if (request !== null) void this.store.generate(request);
  }
}
