import { preparePlanRequest, mapStartLocation, parseCoordinates, StartLocation } from '../utils/plan-request.adapter';
import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, inject, signal } from '@angular/core';
import { ActivityStep, Modification, PlanRequest, PlanResponse } from '../models/plan.model';
import { AccessibilityService } from './accessibility.service';
import { DistrictService } from './district.service';
import { ApiService } from './api.service';
import { UserPreferencesService } from './user-preferences.service';
import { clearPlanSession, readPlanSession, writePlanSession, PlanSessionStorage } from '../utils/plan-session.storage';

@Injectable({ providedIn: 'root' })
export class PlanStoreService {
  private readonly api = inject(ApiService);
  private readonly districts = inject(DistrictService);
  private originVersion = 0;
  private readonly a = inject(AccessibilityService);
  private readonly document = inject(DOCUMENT);
  private readonly preferences = inject(UserPreferencesService);
  private readonly storage = this.getStorage();
  private readonly last = signal<PlanRequest | null>(null);
  private generation = 0;

  readonly lastRequest = this.last.asReadonly();
  readonly planSignal = signal<PlanResponse | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly draftOrigin = signal<StartLocation | null>(null);
  readonly pickingOrigin = signal(false);
  readonly resolvingOrigin = signal(false);
  readonly originError = signal<'originOutside' | 'originLookupError' | null>(null);
  readonly canPickOrigin = computed(() => !this.loading() && !this.resolvingOrigin() && (!this.draftOrigin() || this.pickingOrigin()));
  readonly selectedStepId = signal<string | null>(null);
  readonly activities = computed(() => this.planSignal()?.timeline.filter(
    (step): step is ActivityStep => step.type === 'activity',
  ) ?? []);

  constructor() {
    const restored = readPlanSession(this.storage, this.preferences.saved()?.interests ?? null);
    if (restored) {
      const origin = restored.request.user_context.start_location;
      // Older sessions used coordinates as the query; require a fresh named selection.
      if (!parseCoordinates(origin.query)) {
        this.draftOrigin.set(mapStartLocation(origin.lat, origin.lng, origin.query));
        if (this.draftOrigin()) { this.last.set(restored.request); this.setPlan(restored.plan); }
      } else { clearPlanSession(this.storage); }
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
    this.originVersion += 1;
    this.resolvingOrigin.set(false);
    this.originError.set(null);
    clearPlanSession(this.storage);
    this.last.set(null);
    this.planSignal.set(null);
    this.selectedStepId.set(null);
    this.loading.set(false);
    this.error.set(null);
    this.pickingOrigin.set(false);
  }

  async selectOrigin(lat: number, lng: number): Promise<void> {
    if (!this.canPickOrigin()) return;
    const point = mapStartLocation(lat, lng);
    if (!point) return;
    const version = ++this.originVersion;
    this.originError.set(null);
    this.resolvingOrigin.set(true);
    try {
      const name = await this.districts.lookup(point.lat!, point.lng!);
      if (version !== this.originVersion) return;
      if (!name) { this.originError.set('originOutside'); return; }
      const origin = mapStartLocation(point.lat, point.lng, name)!;
      const previous = this.last()?.user_context.start_location;
      if (previous && (previous.lat !== origin.lat || previous.lng !== origin.lng || previous.query !== origin.query)) this.reset();
      this.draftOrigin.set(origin);
      this.pickingOrigin.set(false);
    } catch (error) {
      if (version === this.originVersion) {
        console.warn('[DistrictLookup]', error);
        this.originError.set('originLookupError');
      }
    } finally {
      if (version === this.originVersion) this.resolvingOrigin.set(false);
    }
  }

  async generate(request: PlanRequest): Promise<PlanResponse | null> {
    if (this.loading() || this.resolvingOrigin() || this.pickingOrigin()) return null;

    const generation = ++this.generation;
    const snapshot = preparePlanRequest(request);
    if (!snapshot || parseCoordinates(snapshot.user_context.start_location.query)) { this.error.set(this.a.t('locationHint')); return null; }
    this.pickingOrigin.set(false);
    this.loading.set(true);
    this.error.set(null);

    try {
      const plan = await this.api.generate(snapshot);
      if (generation !== this.generation) return null;

      const origin = snapshot.user_context.start_location;
      this.draftOrigin.set(mapStartLocation(origin.lat, origin.lng, origin.query));
      this.last.set(snapshot);
      this.setPlan(plan);
      writePlanSession(this.storage, { request: snapshot, plan });
      return plan;
    } catch (error: unknown) {
      if (generation === this.generation) {
        console.error('[PlanStore] Generation failed:', error);
        const code = error instanceof HttpErrorResponse ? error.error?.error : null;
        switch (code) {
          case 'NO_EVENTS_LOADED': this.error.set(this.a.t('feedUnavailable')); break;
          case 'GTFS_DATE_UNAVAILABLE': this.error.set(this.a.t('scheduleUnavailable')); break;
          case 'ROUTING_UNAVAILABLE': this.error.set(this.a.t('routingUnavailable')); break;
          case 'UNKNOWN_START_LOCATION': this.error.set(this.a.t('locationHint')); break;
          default: this.error.set(this.a.t('error'));
        }
      }
      return null;
    } finally {
      if (generation === this.generation) this.loading.set(false);
    }
  }

  async modify(kind: Modification): Promise<PlanResponse | null> {
    const previousRequest = this.last();
    if (previousRequest === null || this.loading() || this.pickingOrigin()) return null;

    const request = structuredClone(previousRequest);
    const context = request.user_context;
    context.language = this.a.language();

    if (kind === 'early') {
      if (context.time_window.start >= '18:00') return null;
      if (context.time_window.end > '18:00') context.time_window.end = '18:00';
    }
    if (kind === 'indoor') context.indoor_only = true;

    return this.generate(request);
  }
}
