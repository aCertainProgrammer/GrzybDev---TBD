import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { ActivityStep, Modification, PlanRequest, PlanResponse } from '../models/plan.model';
import { AccessibilityService } from './accessibility.service';
import { ApiService } from './api.service';
import { UserPreferencesService } from './user-preferences.service';
import { clearPlanSession, readPlanSession, writePlanSession, PlanSessionStorage } from '../utils/plan-session.storage';

@Injectable({ providedIn: 'root' })
export class PlanStoreService {
  private readonly api = inject(ApiService);
  private readonly a = inject(AccessibilityService);
  private readonly document = inject(DOCUMENT);
  private readonly preferences = inject(UserPreferencesService);
  private readonly storage = this.getStorage();
  private readonly last = signal<PlanRequest | null>(null);
  private nearby = false;
  private generation = 0;

  readonly isMock = this.api.useMockData;
  readonly lastRequest = this.last.asReadonly();
  readonly planSignal = signal<PlanResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal(false);
  readonly selectedStepId = signal<string | null>(null);
  readonly activities = computed(() => this.planSignal()?.timeline.filter(
    (step): step is ActivityStep => step.type === 'activity',
  ) ?? []);

  constructor() {
    if (this.isMock) return;
    const restored = readPlanSession(this.storage, this.preferences.saved()?.interests ?? null);
    if (restored) {
      this.last.set(restored.request);
      this.setPlan(restored.plan);
    }
  }

  private getStorage(): PlanSessionStorage | null {
    try {
      return this.document.defaultView?.sessionStorage ?? null;
    } catch {
      return null;
    }
  }

  setPlan(plan: PlanResponse): void {
    this.planSignal.set(plan);
    this.selectedStepId.set(null);
  }

  reset(): void {
    // Invalidate pending responses after interests change.
    this.generation += 1;
    clearPlanSession(this.storage);
    this.last.set(null);
    this.nearby = false;
    this.planSignal.set(null);
    this.selectedStepId.set(null);
    this.loading.set(false);
    this.error.set(false);
  }

  async generate(request: PlanRequest, nearby = false): Promise<PlanResponse | null> {
    if (this.loading()) return null;

    const generation = ++this.generation;
    const snapshot = structuredClone(request);
    this.loading.set(true);
    this.error.set(false);

    try {
      const plan = await this.api.generate(snapshot, nearby);
      if (generation !== this.generation) return null;

      this.last.set(snapshot);
      this.nearby = nearby;
      this.setPlan(plan);
      if (!this.isMock) writePlanSession(this.storage, { request: snapshot, plan });
      return plan;
    } catch (error: unknown) {
      if (generation === this.generation) {
        console.error('[PlanStore] Generation failed:', error);
        this.error.set(true);
      }
      return null;
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }

  async modify(kind: Modification): Promise<PlanResponse | null> {
    const previousRequest = this.last();
    if (previousRequest === null || this.loading()) return null;
    if (kind === 'nearby' && !this.isMock) return null;

    const request = structuredClone(previousRequest);
    const context = request.user_context;
    context.language = this.a.language();

    if (kind === 'early') {
      if (context.time_window.start >= '18:00') return null;
      if (context.time_window.end > '18:00') context.time_window.end = '18:00';
    }
    if (kind === 'indoor') context.indoor_only = true;

    return this.generate(request, this.nearby || kind === 'nearby');
  }
}
