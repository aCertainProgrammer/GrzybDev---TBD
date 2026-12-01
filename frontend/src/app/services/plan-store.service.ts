import { Injectable, inject, signal, computed } from "@angular/core";
import {
  ActivityStep,
  Modification,
  PlanRequest,
  PlanResponse,
} from "../models/plan.model";
import { ApiService } from "./api.service";
import { AccessibilityService } from "./accessibility.service";
@Injectable({ providedIn: "root" })
export class PlanStoreService {
  private api = inject(ApiService);
  private a = inject(AccessibilityService);
  readonly isMock = this.api.useMockData;
  readonly planSignal = signal<PlanResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly selectedStepId = signal<string | null>(null);
  readonly activities = computed(
    () =>
      this.planSignal()?.timeline.filter(
        (s): s is ActivityStep => s.type === "activity",
      ) ?? [],
  );
  private last: PlanRequest | null = null;
  private nearby = false;
  setPlan(plan: PlanResponse) {
    this.planSignal.set(plan);
    this.selectedStepId.set(null);
  }
  async generate(request: PlanRequest, nearby = false) {
    if (this.loading()) return;
    this.last = structuredClone(request);
    this.nearby = nearby;
    this.loading.set(true);
    this.error.set(false);
    try {
      this.setPlan(await this.api.generate(request, nearby));
    } catch {
      this.error.set(true);
    } finally {
      this.loading.set(false);
    }
  }
  async modify(kind: Modification) {
    if (!this.last) return;
    const request = structuredClone(this.last);
    const c = request.user_context;
    c.language = this.a.language();
    if (kind === "early" && c.time_window.end > "18:00") {
      if (c.time_window.start >= "18:00") {
        this.setPlan({
          ...this.planSignal()!,
          timeline: [],
          summary: {
            estimated_cost_pln: 0,
            has_unknown_prices: false,
            activities_count: 0,
            total_duration_minutes: 0,
          },
        });
        return;
      }
      c.time_window.end = "18:00";
    }
    if (kind === "indoor") c.indoor_only = true;
    await this.generate(request, this.nearby || kind === "nearby");
  }
}
