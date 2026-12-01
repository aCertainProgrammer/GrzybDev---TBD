import { AccessibilityNeeds, PlanRequest } from "../models/plan.model";
import { UserPreferences } from "../models/user-preferences.model";

export interface PlannerInput {
  query: string;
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
}

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function isDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

export function buildPlanRequest(
  input: PlannerInput,
  preferences: UserPreferences,
): PlanRequest | null {
  const query = input.query.trim();
  const budget = Number(input.budget);
  if (
    !query ||
    !isDate(input.date) ||
    !TIME_PATTERN.test(input.start) ||
    !TIME_PATTERN.test(input.end) ||
    input.start >= input.end ||
    !input.budget.trim() ||
    !Number.isFinite(budget) ||
    budget < 0
  ) {
    return null;
  }

  return {
    ...(input.allowUnknownPrices && budget > 0 ? {
      planner_options: { allow_unknown_event_prices: true, allow_unknown_transport_prices: true },
    } : {}),
    user_context: {
      language: preferences.language,
      start_location: {
        query,
        lat: null,
        lng: null,
      },
      date: input.date,
      time_window: { start: input.start, end: input.end },
      budget_pln: budget,
      tags: [...preferences.interests],
      accessibility_needs: { ...input.accessibilityNeeds },
      car_available: input.carAvailable,
      has_transit_pass: input.hasTransitPass,
      has_bike_or_scooter: input.hasBikeOrScooter,
      indoor_only: input.indoorOnly,
    },
  };
}
