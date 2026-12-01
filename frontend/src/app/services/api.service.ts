import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { PlanRequest, PlanResponse } from '../models/plan.model';
import { adaptPlanResponse } from '../utils/plan-response.adapter';
import { mockPlan } from './mock-plan';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  readonly useMockData = environment.useMockData;

  async generate(request: PlanRequest, nearby = false): Promise<PlanResponse> {
    if (this.useMockData) return mockPlan(request, nearby);

    const baseUrl = environment.apiUrl.replace(/\/+$/, '');
    const response = await firstValueFrom(
      this.http.post<unknown>(`${baseUrl}/plan`, request),
    );
    return adaptPlanResponse(response);
  }
}
