import { Injectable, computed, inject, signal } from "@angular/core";
import {
  ActivityStep,
  Modification,
  PlanRequest,
  PlanResponse,
} from "../models/plan.model";
import { AccessibilityService } from "./accessibility.service";
import { ApiService } from "./api.service";

@Injectable({ providedIn: "root" })
export class PlanStoreService {
  private readonly api = inject(ApiService);
  private readonly a = inject(AccessibilityService);
  private last: PlanRequest | null = null;
  private nearby = false;
  private generation = 0;

  readonly isMock = this.api.useMockData;
  readonly planSignal = signal<PlanResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly selectedStepId = signal<string | null>(null);
  readonly activities = computed(
    () =>
      this.planSignal()?.timeline.filter(
        (step): step is ActivityStep => step.type === "activity",
      ) ?? [],
  );

  setPlan(plan: PlanResponse): void {
    this.planSignal.set(plan);
    this.selectedStepId.set(null);
  }

  reset(): void {
    // Ignore any old response that arrives after preferences have changed.
    this.generation += 1;
    this.last = null;
    this.nearby = false;
    this.planSignal.set(null);
    this.selectedStepId.set(null);
    this.loading.set(false);
    this.error.set(false);
  }

  async generate(request: PlanRequest, nearby = false): Promise<void> {
    if (this.loading()) return;
    const generation = ++this.generation;
    const snapshot = structuredClone(request);
    this.last = snapshot;
    this.nearby = nearby;
    this.loading.set(true);
    this.error.set(false);
    try {
      const plan = await this.api.generate(snapshot, nearby);
      if (generation === this.generation) this.setPlan(plan);
    } catch {
      if (generation === this.generation) this.error.set(true);
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }

  async modify(kind: Modification): Promise<void> {
    if (this.last === null || this.loading()) return;
    const request = structuredClone(this.last);
    const context = request.user_context;
    context.language = this.a.language();
    if (kind === "early" && context.time_window.end > "18:00") {
      if (context.time_window.start >= "18:00") {
        const plan = this.planSignal();
        if (plan !== null) {
          this.setPlan({
            ...plan,
            timeline: [],
            summary: {
              estimated_cost_pln: 0,
              has_unknown_prices: false,
              activities_count: 0,
              total_duration_minutes: 0,
            },
          });
        }
        return;
      }
      context.time_window.end = "18:00";
    }
    if (kind === "indoor") context.indoor_only = true;
    await this.generate(request, this.nearby || kind === "nearby");
  }
}
