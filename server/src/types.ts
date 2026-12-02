import type { TransportPreferences, TransportConnection } from './transport-types.js';

export interface Coordinates {
  lat: number | null;
  lng: number | null;
}

export interface AccessibilityNeeds {
  avoid_stairs: boolean;
  avoid_transfers: boolean;
  stroller_friendly: boolean;
  induction_loop: boolean;
}

export interface PlanRequest {
  user_context: {
    language: string;
    start_location: Coordinates & { query: string; city?: string };
    date: string; // YYYY-MM-DD, Europe/Warsaw (civil time)
    time_window: { start: string; end: string }; // HH:mm
    budget_pln: number;
    group_size?: number;
    booking_date?: string; // YYYY-MM-DD. Default quote assumes purchase on the day.
    booking_online?: boolean;
    salon_kultury_card?: boolean;
    own_3d_glasses?: boolean;
    tags: string[];
    accessibility_needs: AccessibilityNeeds;
    indoor_only: boolean;
    car_available?: boolean;
    has_bike_or_scooter?: boolean;
    has_transit_pass?: boolean;
    transport_preferences?: TransportPreferences;
  };
}

export interface EventLocation extends Coordinates {
  city?: string;
  name: string | null;
  address: string | null;
  district: string | null;
}

export interface ActivityAccessibility {
  step_free_access: boolean | null;
  elevator: boolean | null;
  accessible_toilet: boolean | null;
  induction_loop: boolean | null;
}

export interface ActivityEvent {
  activity_id?: string;
  id?: string;
  type: 'activity';
  start_date_time: string; // DD.MM.YYYY HH:mm
  end_date_time: string;
  title: string;
  category: string | null;
  tags: string[];
  description: string | null;
  location: EventLocation;
  cost: { amount_pln: number | null; display: string };
  is_indoor: boolean | null;
  accessibility: ActivityAccessibility;
  source: { name: string | null; url: string };
}

export interface ActivityItem extends Omit<ActivityEvent, 'tags' | 'location' | 'id' | 'activity_id'> {
  location: Omit<EventLocation, 'city'> & { distance_from_start_km: number | null };
}

/** Public transit row: exactly the fields in the source README. */
export interface PlanTransitItem {
  type: 'transit';
  start_date_time: string;
  end_date_time: string;
  mode: string;
  line: string | null;
  from_stop: string | null;
  to_stop: string | null;
  transfers: number | null;
  duration_minutes: number;
}

/** Internal routing data; never serialize directly from /api/plan. */
export interface TransitItem extends PlanTransitItem {
  is_estimate: boolean;
  cost_pln: number | null;
  step_free_access: boolean | null;
  stroller_friendly: boolean | null;
}

export interface BreakItem {
  type: 'break';
  start_date_time: string;
  end_date_time: string;
  note: string;
}

export interface Weather {
  condition: string | null;
  temperature_c: number | null;
  description: string;
  indoor_recommended: boolean | null;
}

/** Public /api/plan summary. No routing-only metadata. */
export interface PlanSummary {
  estimated_cost_pln: number;
  has_unknown_prices: boolean;
  activities_count: number;
  total_duration_minutes: number;
}

/** Public response matching the source README field-for-field. Missing source
 * data stays null; the example values in the README are not fabricated defaults. */
export interface PlanResponse {
  hash: string;
  weather: Weather;
  summary: PlanSummary;
  timeline: (ActivityItem | PlanTransitItem | BreakItem)[];
}

/** Internal search result. Convert with toPlanResponse() at the API boundary. */
export interface PlannerResult extends Omit<PlanResponse, 'summary' | 'timeline'> {
  summary: PlanSummary & {
    has_estimated_transport_costs?: boolean;
    budget_confirmed?: boolean;
  };
  timeline: (ActivityItem | TransitItem | BreakItem)[];
  transport_connections?: TransportConnection[];
  routing?: { provider: string; warnings: string[]; queries: number };
}

export interface TravelPoint extends Coordinates {
  name: string | null;
  address: string | null;
}

export interface TravelQuery {
  from: TravelPoint;
  to: TravelPoint;
  earliest_departure: string;
  arrive_by: string;
  accessibility_needs: AccessibilityNeeds;
  transport_preferences?: TransportPreferences;
}

// null means there is no feasible connection. Zero-duration legs are allowed.
// A provider must return an actual or explicitly estimated connection and its fare.
export type TravelProvider = (query: TravelQuery) => TransitItem | null;

export interface PlannerOptions {
  /** Include activities with unlisted prices by default, including at a zero budget. */
  allowUnknownPrices?: boolean;
  /** Optional weather metadata only; it never changes the selected plan. */
  weather?: Weather;
  /** Optional synchronous adapter over precomputed route data. */
  travelProvider?: TravelProvider;
  /** Multiple alternatives for an edge, used by the shared search engine. */
  travelOptionsProvider?: (query: TravelQuery) => TransitItem[];
  includeTransportOptions?: boolean;
  /** Allow unpriced fares at a positive budget by default. False also requires a resolved journey. */
  allowUnknownTransportPrices?: boolean;
  /** Buffer before an activity; async API defaults to 3 minutes. */
  arrivalBufferMinutes?: number;
  /** With true, required route accessibility must be confirmed, not merely unknown. */
  requireVerifiedAccessibleRoutes?: boolean;
  /** Beam width per ending activity; controls quality versus runtime. Default: 32. */
  beamWidth?: number;
  /** Limit costly network planning on dense event feeds. Default: 24 distinct offers, with all schedules of each selected offer. */
  maxCandidateEvents?: number;
  /** At most this many possible predecessor activities per event. Default: 2. */
  maxPreviousConnections?: number;
  /** Default walking estimator parameters (not public-transport schedule data). */
  walkingSpeedKmh?: number;
  walkingDetourFactor?: number;
  maxWalkingMinutes?: number;
  walkingBufferMinutes?: number;
}
