import { preparePlanRequest, resolveStartLocation, parseCoordinates, mapStartLocation, StartLocation } from "./plan-request.adapter";
import { AccessibilityNeeds, PlanRequest } from "../models/plan.model";
import { UserPreferences } from "../models/user-preferences.model";

export interface PlannerInput {
  query?: string;
  origin?: StartLocation;
  coordinates?: string;
  date: string;
  start: string;
  end: string;
  budget: string;
  accessibilityNeeds: AccessibilityNeeds;
  carAvailable: boolean;
  hasTransitPass: boolean;
  hasBikeOrScooter: boolean;
  indoorOnly: boolean;
  allowUnknownPrices: boolean;
  walkOnly?: boolean;
  allInterests?: boolean;
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export function validPlanDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function validPlanTimeWindow(start: string, end: string): boolean {
  return TIME_PATTERN.test(start) && TIME_PATTERN.test(end) && start < end;
}

export function validPlanBudget(value: string): boolean {
  const budget = Number(value);
  return !!value.trim() && Number.isFinite(budget) && budget >= 0 &&
    Math.abs(budget * 100 - Math.round(budget * 100)) <= 1e-6;
}

export function buildPlanRequest(
  input: PlannerInput,
  preferences: UserPreferences,
): PlanRequest | null {
  const query = input.query?.trim() ?? "";
  const budget = Number(input.budget);
  if (
    (!input.origin && !query) ||
    !validPlanDate(input.date) ||
    !validPlanTimeWindow(input.start, input.end) ||
    !validPlanBudget(input.budget)
  ) {
    return null;
  }

  const coordinates = input.coordinates?.trim() ? parseCoordinates(input.coordinates) : null;
  if (!input.origin && input.coordinates?.trim() && !coordinates) return null;
  const origin = input.origin ? mapStartLocation(input.origin.lat, input.origin.lng, input.origin.query) :
    resolveStartLocation({ query, lat: coordinates?.lat ?? null, lng: coordinates?.lng ?? null });
  if (!origin) return null;
  return preparePlanRequest({
    ...(input.allowUnknownPrices && budget > 0 ? {
      planner_options: { allow_unknown_event_prices: false, allow_unknown_transport_prices: true },
    } : {}),
    user_context: {
      language: preferences.language,
      start_location: origin,
      date: input.date,
      time_window: { start: input.start, end: input.end },
      budget_pln: budget,
      tags: input.allInterests ? [] : [...preferences.interests],
      accessibility_needs: { ...input.accessibilityNeeds },
      car_available: input.walkOnly ? false : input.carAvailable,
      transport_preferences: { modes: input.walkOnly ? ["walk"] : input.carAvailable ? ["walk", "transit", "car"] : ["walk", "transit"], car_available: !input.walkOnly && input.carAvailable },
      "scooter/bike available": input.hasBikeOrScooter,
      has_transit_pass: input.hasTransitPass,
      has_bike_or_scooter: input.hasBikeOrScooter,
      indoor_only: input.indoorOnly,
    },
  });
}
