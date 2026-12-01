import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../environments/environment';
import { PlanRequest, PlanResponse } from '../models/plan.model';
import { adaptPlanResponse } from '../utils/plan-response.adapter';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  async generate(request: PlanRequest): Promise<PlanResponse> {
    const baseUrl = environment.apiUrl.replace(/\/+$/, '');
    const response = await firstValueFrom(
      this.http.post<unknown>(`${baseUrl}/plan`, request),
    );
    return adaptPlanResponse(response);
  }
}
