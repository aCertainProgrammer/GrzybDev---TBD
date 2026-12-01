import { Injectable, inject } from "@angular/core";
import { HttpClient } from "@angular/common/http";
import { firstValueFrom } from "rxjs";
import { environment } from "../../environments/environment";
import { PlanRequest, PlanResponse } from "../models/plan.model";
import { mockPlan } from "./mock-plan";
@Injectable({ providedIn: "root" })
export class ApiService {
  private http = inject(HttpClient);
  readonly useMockData = environment.useMockData;
  async generate(request: PlanRequest, nearby = false): Promise<PlanResponse> {
    return this.useMockData
      ? mockPlan(request, nearby)
      : firstValueFrom(
          this.http.post<PlanResponse>(`${environment.apiUrl}/plan`, request),
        );
  }
}
