export const STATION_LIMIT_REACHED_MESSAGE = "Station limit reached. Contact support to increase your station limit.";

export function getStationLimit(tenant, plans) {
  const limit = tenant?.stationLimit ?? plans?.[tenant?.plan]?.stations;
  return Number.isSafeInteger(limit) && limit >= 1 ? limit : null;
}
