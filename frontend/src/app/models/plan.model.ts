export type Language = "pl" | "en" | "ua";
export interface AccessibilityNeeds {
  avoid_stairs: boolean;
  avoid_transfers: boolean;
  stroller_friendly: boolean;
  induction_loop: boolean;
}
export interface PlanRequest {
  user_context: {
    language: Language;
    start_location: { query: string; lat: number | null; lng: number | null };
    date: string;
    time_window: { start: string; end: string };
    budget_pln: number;
    tags: string[];
    accessibility_needs: AccessibilityNeeds;
    indoor_only: boolean;
  };
}
export interface StepBase {
  id: string;
  start_time: string;
  end_time: string;
}
export interface ActivityStep extends StepBase {
  type: "activity";
  title: string;
  category: string | null;
  description: string | null;
  location: {
    name: string | null;
    address: string | null;
    district: string | null;
    lat: number | null;
    lng: number | null;
    distance_from_start_km: number | null;
  };
  cost: { amount_pln: number | null; display: string | null };
  is_indoor: boolean | null;
  accessibility: {
    step_free_access: boolean | null;
    elevator: boolean | null;
    accessible_toilet: boolean | null;
    induction_loop: boolean | null;
  };
  source: { name: string; url: string };
  plan_b: PlanB | null;
}
export interface PlanB {
  title: string;
  reason: string | null;
  location_name: string | null;
  cost_display: string | null;
  source_url: string;
}
export interface TransitStep extends StepBase {
  type: "transit";
  mode: string | null;
  line: string | null;
  from_stop: string | null;
  to_stop: string | null;
  transfers: number | null;
  duration_minutes: number | null;
}
export interface BreakStep extends StepBase {
  type: "break";
  note: string | null;
}
export type TimelineStep = ActivityStep | TransitStep | BreakStep;
export interface PlanResponse {
  hash: string;
  weather: {
    condition: string | null;
    temperature_c: number | null;
    description: string | null;
    indoor_recommended: boolean | null;
  };
  summary: {
    estimated_cost_pln: number | null;
    has_unknown_prices: boolean;
    activities_count: number;
    total_duration_minutes: number;
  };
  timeline: TimelineStep[];
}
export type Modification = "nearby" | "early" | "indoor";
