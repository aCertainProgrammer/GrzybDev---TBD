
import {
  Injectable,
  inject,
  signal,
  computed,
} from '@angular/core';

import {
  ActivityStep,
  Modification,
  PlanRequest,
  PlanResponse,
} from '../models/plan.model';

import { ApiService } from './api.service';
import { AccessibilityService } from './accessibility.service';

@Injectable({ providedIn: 'root' })
export class PlanStoreService {
  private readonly api = inject(ApiService);
  private readonly a = inject(AccessibilityService);

  readonly isMock = this.api.useMockData;

  readonly planSignal = signal<PlanResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly selectedStepId = signal<string | null>(null);

  private readonly last = signal<PlanRequest | null>(null);
  private nearby = false;

  readonly lastRequest = this.last.asReadonly();

  readonly activities = computed(() =>
    this.planSignal()?.timeline.filter(
      (step): step is ActivityStep =>
        step.type === 'activity'
    ) ?? []
  );

  setPlan(plan: PlanResponse): void {
    this.planSignal.set(plan);
    this.selectedStepId.set(null);
  }

  async generate(
    request: PlanRequest,
    nearby = false
  ): Promise<PlanResponse | null> {
    if (this.loading()) {
      return null;
    }

    this.loading.set(true);
    this.error.set(false);

    try {
      const plan = await this.api.generate(request, nearby);

      this.last.set(structuredClone(request));
      this.nearby = nearby;

      this.setPlan(plan);

      return plan;
    } catch (error: unknown) {
      console.error('[PlanStore] Generation failed:', error);
      this.error.set(true);

      return null;
    } finally {
      this.loading.set(false);
    }
  }

  async modify(
    kind: Modification
  ): Promise<PlanResponse | null> {
    const previousRequest = this.last();

    if (!previousRequest || this.loading()) {
      return null;
    }

    if (kind === 'nearby' && !this.isMock) {
      return null;
    }

    const request = structuredClone(previousRequest);
    const context = request.user_context;

    context.language = this.a.language();

    if (kind === 'early') {
      if (context.time_window.start >= '18:00') {
        return null;
      }

      if (context.time_window.end > '18:00') {
        context.time_window.end = '18:00';
      }
    }

    if (kind === 'indoor') {
      context.indoor_only = true;
    }

    return this.generate(
      request,
      this.nearby || kind === 'nearby'
    );
  }
}
