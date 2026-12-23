export function getStationLimit(tenant, plans) {
  const limit = tenant?.stationLimit ?? plans?.[tenant?.plan]?.stations;
  return Number.isSafeInteger(limit) && limit >= 1 ? limit : null;
}
