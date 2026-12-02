import type { AsyncTravelProvider, TransportOptionsRequest, DisplayTransportOption } from './transport-types.js';
import { moneyCents } from './events.js';
import { personalVehicleFare, pointKey, rejectionReasons } from './transport-policy.js';
import { validateTravelQuery } from './otp.js';

/** Standalone comparison endpoint: return disabled alternatives as well as selectable ones. */
export async function getTransportOptions(request: TransportOptionsRequest, provider: AsyncTravelProvider) {
  validateTravelQuery(request);
  const budget = moneyCents(request.budget_pln);
  if (budget === null) throw new RangeError('Invalid budget_pln');
  if (request.allow_unknown_prices !== undefined && typeof request.allow_unknown_prices !== 'boolean') throw new TypeError('Invalid allow_unknown_prices');
  if (request.require_verified_accessible_routes !== undefined && typeof request.require_verified_accessible_routes !== 'boolean') throw new TypeError('Invalid require_verified_accessible_routes');
  const result = await provider(request);
  const options: DisplayTransportOption[] = result.options.map(personalVehicleFare).map(route => {
    const reasons = rejectionReasons(route, request, { budgetCents: budget,
      allowUnknown: request.allow_unknown_prices === true && budget > 0,
      verifyAccessibility: request.require_verified_accessible_routes !== false,
      bikeAt: request.transport_preferences?.has_bike_or_scooter ? pointKey(request.from) : null,
      carAt: request.transport_preferences?.car_available === true ? pointKey(request.from) : null });
    return { ...route, selectable: reasons.length === 0, rejection_reasons: reasons, requires_replan: true };
  });
  return { ...result, options, status: result.modes.every(m => m.status === 'error') ? 'unavailable' as const
    : result.modes.some(m => m.status === 'error') ? 'partial' as const : 'ok' as const };
}
