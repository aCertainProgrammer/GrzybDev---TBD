export type Language = 'pl' | 'en' | 'ua';

export interface AccessibilityNeeds {
  avoid_stairs: boolean;
  avoid_transfers: boolean;
  stroller_friendly: boolean;
  induction_loop: boolean;
}

export type TransportMode = 'walk' | 'transit' | 'car';
export interface TransportPreferences {
  modes: TransportMode[];
  car_available: boolean;
  max_transfers?: number;
}

export interface PlanRequest {
  planner_options?: { allow_unknown_event_prices: boolean; allow_unknown_transport_prices: boolean };
  user_context: {
    language: Language;
    start_location: { query: string; lat: number | null; lng: number | null };
    date: string;
    time_window: { start: string; end: string };
    budget_pln: number;
    tags: string[];
    accessibility_needs: AccessibilityNeeds;
    car_available: boolean;
    has_transit_pass: boolean;
    has_bike_or_scooter: boolean;
    "scooter/bike available"?: boolean;
    transport_preferences?: TransportPreferences;
    indoor_only: boolean;
  };
}

// HTTP request uses the README's exact field names. The optional extensions
// are consumed by the server in this repository; UI-only aliases stay local.
export interface BackendPlanRequest {
  planner_options?: { allow_unknown_transport_prices: boolean };
  user_context: Omit<PlanRequest['user_context'], 'has_transit_pass' | 'has_bike_or_scooter' | 'scooter/bike available' | 'transport_preferences'> & {
    'scooter/bike available': boolean;
    transport_preferences: TransportPreferences;
  };
}

export interface StepBase {
  id: string;
  start_time: string;
  end_time: string;
  start_date_time: string;
  end_date_time: string;
}

export interface PlanB {
  title: string;
  reason: string | null;
  location_name: string | null;
  cost_display: string | null;
  source_url: string;
}

export interface ActivityStep extends StepBase {
  type: 'activity';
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
  source: { name: string | null; url: string };
  plan_b: PlanB | null;
}

export interface TransitStep extends StepBase {
  type: 'transit';
  mode: string | null;
  line: string | null;
  from_stop: string | null;
  to_stop: string | null;
  transfers: number | null;
  duration_minutes: number | null;
}

export interface BreakStep extends StepBase {
  type: 'break';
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

// Contract returned by POST /api/plan. UI-only fields are added by the adapter.
interface BackendStepBase {
  start_date_time: string;
  end_date_time: string;
}
export type BackendActivityStep = Omit<ActivityStep, keyof StepBase | 'plan_b'> &
  BackendStepBase & { plan_b?: PlanB | null };
export type BackendTransitStep = Omit<TransitStep, keyof StepBase> & BackendStepBase;
export type BackendBreakStep = Omit<BreakStep, keyof StepBase> & BackendStepBase;
export type BackendTimelineStep = BackendActivityStep | BackendTransitStep | BackendBreakStep;
export type BackendPlanResponse = Omit<PlanResponse, 'timeline'> & {
  timeline: BackendTimelineStep[];
};

export type Modification = 'early' | 'indoor';
