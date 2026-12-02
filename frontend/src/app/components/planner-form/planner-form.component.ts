import { ChangeDetectionStrategy, Component, ElementRef, Injector, afterNextRender, computed, inject, signal, viewChild } from '@angular/core';
import { AccessibilityNeeds } from '../../models/plan.model';
import { Interest } from '../../models/user-preferences.model';
import { AccessibilityService, TranslationKey } from '../../services/accessibility.service';
import { PlanStoreService } from '../../services/plan-store.service';
import { UserPreferencesService } from '../../services/user-preferences.service';
import { buildPlanRequest, validPlanDate, validPlanTimeWindow, validPlanBudget } from '../../utils/planner-request';

@Component({
  selector: 'app-planner-form',
  standalone: true,
  templateUrl: './planner-form.component.html',
  styleUrl: './planner-form.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PlannerFormComponent {
  readonly a = inject(AccessibilityService);
  readonly store = inject(PlanStoreService);
  readonly preferences = inject(UserPreferencesService);
  readonly date = signal(new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Warsaw',
  }).format(new Date()));
  readonly start = signal('12:00');
  readonly end = signal('20:00');
  readonly budget = signal('50');
  readonly allowUnknownPrices = signal(false);
  readonly carAvailable = signal(false);
  readonly walkOnly = signal(false);
  readonly allInterests = signal(true);
  readonly hasTransitPass = signal(false);
  readonly hasBikeOrScooter = signal(false);
  readonly indoor = signal(false);
  readonly invalid = signal(false);
  readonly step = signal(0);
  readonly steps: readonly TranslationKey[] = ['wizardDate', 'wizardTime', 'wizardBudget', 'wizardTransport', 'wizardAccess', 'wizardInterests'];
  readonly blocked = computed(() => this.store.loading() || this.store.resolvingOrigin() || !this.store.draftOrigin() || this.store.pickingOrigin());
  readonly stepValid = computed(() => {
    switch (this.step()) {
      case 0: return validPlanDate(this.date());
      case 1: return validPlanTimeWindow(this.start(), this.end());
      case 2: return validPlanBudget(this.budget());
      default: return true;
    }
  });
  private readonly injector = inject(Injector);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('wizard');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('wizardHeading');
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
    teatr: 'theatre', film: 'film', wystawa: 'exhibition', rozrywka: 'entertainment',
    spotkanie: 'meeting', konferencja: 'conference', inne: 'otherInterest',
  };

  constructor() { this.restoreRequest(); }

  private restoreRequest(): void {
    const context = this.store.lastRequest()?.user_context;
    if (!context) return;
    this.date.set(context.date);
    this.start.set(context.time_window.start);
    this.end.set(context.time_window.end);
    this.budget.set(String(context.budget_pln));
    this.carAvailable.set(context.car_available);
    this.walkOnly.set(context.transport_preferences?.modes?.includes('transit') === false);
    this.allInterests.set(context.tags.length === 0);
    this.hasTransitPass.set(context.has_transit_pass);
    this.hasBikeOrScooter.set(context.has_bike_or_scooter);
    this.indoor.set(context.indoor_only);
    this.allowUnknownPrices.set(this.store.lastRequest()?.planner_options?.allow_unknown_transport_prices === true);
    this.access.set({ ...context.accessibility_needs });
  }

  openWizard(): void {
    if (this.blocked()) return;
    this.restoreRequest();
    this.step.set(0);
    this.invalid.set(false);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) dialog.showModal();
    this.focusHeading();
  }

  private focusHeading(): void {
    afterNextRender(() => {
      if (this.dialog().nativeElement.open) this.heading().nativeElement.focus();
    }, { injector: this.injector });
  }

  closeWizard(): void {
    this.dialog().nativeElement.close();
    this.invalid.set(false);
  }

  back(): void {
    if (this.step() === 0) return;
    this.step.update(value => value - 1);
    this.invalid.set(false);
    this.focusHeading();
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
    if (this.blocked()) { this.closeWizard(); return; }
    if (!this.stepValid()) { this.invalid.set(true); return; }
    if (this.step() < this.steps.length - 1) {
      this.step.update(value => value + 1);
      this.invalid.set(false);
      this.focusHeading();
      return;
    }
    const origin = this.store.draftOrigin();
    if (!origin) return;
    const request = buildPlanRequest({
      origin,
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
      walkOnly: this.walkOnly(),
      allInterests: this.allInterests(),
    }, this.preferences.active());
    this.invalid.set(request === null);
    if (request !== null) {
      this.closeWizard();
      void this.store.generate(request);
    } else {
      // Return to the first incomplete input rather than trapping the user on the last page.
      this.step.set(!validPlanDate(this.date()) ? 0 : !validPlanTimeWindow(this.start(), this.end()) ? 1 : !validPlanBudget(this.budget()) ? 2 : 0);
      this.focusHeading();
    }
  }
}
