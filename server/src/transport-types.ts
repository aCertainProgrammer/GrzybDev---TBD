import type { AccessibilityNeeds, Coordinates, PlannerOptions, TransitItem, TravelPoint, TravelQuery } from './types.js';

export type TransportMode = 'walk' | 'transit' | 'car' | 'bicycle';
export type PublicTransportMode = 'TRAM' | 'BUS' | 'RAIL' | 'SUBWAY' | 'FERRY' | 'TROLLEYBUS';

export interface TransportPreferences {
  /** Default: walk and transit. A car must additionally be declared available. */
  modes?: TransportMode[];
  car_available?: boolean;
  has_bike_or_scooter?: boolean;
  has_transit_pass?: boolean;
  max_walk_minutes?: number;
  max_transfers?: number;
  transit_modes?: PublicTransportMode[];
  /** Explicit agency IDs covered by the user's existing pass, e.g. ZTM:1.
   * IDs must be obtained from the imported feed, never guessed. */
  transit_pass_agency_ids?: string[];
}

export interface RoutePlace extends Coordinates {
  name: string | null;
  stop_id: string | null;
  wheelchair_boarding: boolean | null;
}

export interface RouteStep {
  mode: string;
  start_time: string; // ISO 8601 with explicit offset, never server-local time
  end_time: string;
  duration_seconds: number;
  distance_meters: number | null;
  from: RoutePlace;
  to: RoutePlace;
  line: string | null;
  direction: string | null;
  route_id: string | null;
  trip_id: string | null;
  agency_id: string | null;
  agency_name: string | null;
  agency_url: string | null;
  stay_on_vehicle: boolean;
  vehicle_wheelchair_accessible: boolean | null;
  realtime: boolean;
  geometry: { type: 'LineString'; coordinates: [number, number][] } | null;
}

export interface TransportOption extends TransitItem {
  id: string;
  mode_group: TransportMode;
  departure_time: string;
  arrival_time: string;
  duration_seconds: number;
  distance_meters: number | null;
  walking_minutes: number;
  steps: RouteStep[];
  provider: 'opentripplanner';
  cost_basis: 'walking' | 'personal_car' | 'personal_bicycle' | 'single_ticket' | 'existing_pass' | 'resolver' | 'unknown';
  cost_is_estimate: boolean;
  realtime: boolean;
  accessibility_requested: boolean;
  warnings: string[];
  attribution: string[];
}

export interface RoutingModeStatus {
  mode: TransportMode;
  status: 'ok' | 'no_route' | 'error';
  codes: string[];
}
export interface RoutingResult {
  options: TransportOption[];
  modes: RoutingModeStatus[];
  warnings: string[];
}
export type AsyncTravelProvider = (query: TravelQuery) => Promise<RoutingResult>;

/** A resolver must price the complete connection, including transfers.
 * null means not known. Never use a made-up flat fare as a verified cost. */
export type FareResolver = (
  route: Readonly<TransportOption>, query: Readonly<TravelQuery>
) => Promise<{ amount_pln: number; is_estimate: boolean } | null>;

export interface OtpProviderOptions {
  localTransitAgencyIds?: string[];
  endpoint?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
  itinerariesPerMode?: number;
  searchWindowMinutes?: number;
  fareResolver?: FareResolver;
  /** For tests; timestamps do not affect route IDs. */
  now?: () => number;
}

export interface DisplayTransportOption extends TransportOption {
  selectable: boolean;
  rejection_reasons: string[];
  /** Changing a leg may affect the budget or where the user's car is parked. */
  requires_replan: boolean;
}
export interface TransportConnection {
  id: string;
  from_activity_index: number | null;
  to_activity_index: number;
  from: TravelPoint;
  to: TravelPoint;
  earliest_departure: string;
  arrive_by: string;
  selected_option_id: string;
  options: DisplayTransportOption[];
}

export interface AsyncPlannerOptions extends Omit<PlannerOptions, 'travelProvider' | 'travelOptionsProvider'> {
  travelProvider: AsyncTravelProvider;
  /** By default, routing failures abort instead of masquerading as no events. */
  failOnRoutingError?: boolean;
  addressResolver?: import('./addresses.js').AddressResolver;
  maxRoutingQueries?: number;
}

export interface TransportOptionsRequest {
  from: TravelPoint;
  to: TravelPoint;
  earliest_departure: string;
  arrive_by: string;
  accessibility_needs: AccessibilityNeeds;
  transport_preferences?: TransportPreferences;
  budget_pln: number;
  allow_unknown_prices?: boolean;
  require_verified_accessible_routes?: boolean;
}
