export const RATES = { Standard: 300, Peak: 360, "VIP room": 450 };
export const MIN = 60000;
export const DAY = 86400000;
export const MEMBER_DISCOUNT = 0.1;
export const MEMBERSHIP_DAYS = 30;

export const isActiveMember = (customer, now = Date.now()) =>
  Number.isFinite(customer?.membershipExpiresAt) && customer.membershipExpiresAt > now;

export const stationRates = (station) => {
  const perHour = station.ratePerHour ?? RATES[station.plan] ?? 0;
  return {
    perMinute: station.ratePerMinute ?? perHour / 60,
    per30Minutes: station.ratePer30Minutes ?? perHour / 2,
    perHour,
  };
};

export const customerRates = (station, customer, now = Date.now()) => {
  const rates = stationRates(station);
  if (!isActiveMember(customer, now)) return rates;
  return Object.fromEntries(Object.entries(rates).map(([unit, rate]) => [
    unit,
    Math.round(rate * (1 - MEMBER_DISCOUNT) * 100) / 100,
  ]));
};

export const gameRates = (station, game, customer, now = Date.now()) => {
  const rates = stationRates(station);
  const offerRates = game?.offerRates || {};
  const offered = Object.fromEntries(Object.entries(rates).map(([unit, rate]) => {
    const offer = offerRates[unit];
    return [unit, Number.isFinite(offer) && offer > 0 ? Math.min(rate, offer) : rate];
  }));
  if (!isActiveMember(customer, now)) return offered;
  return Object.fromEntries(Object.entries(offered).map(([unit, rate]) => [
    unit,
    Math.round(rate * (1 - MEMBER_DISCOUNT) * 100) / 100,
  ]));
};

export const elapsed = (active, now) => (active.pausedAt || now) - active.t0 - active.pausedMs;

export const cost = (active, now) => {
  const duration = elapsed(active, now);
  if (duration <= 0) return 0;
  const perMinute = active.ratePerMinute ?? active.rate / 60;
  const per30Minutes = active.ratePer30Minutes ?? active.rate / 2;
  const perHour = active.ratePerHour ?? active.rate;
  if (active.rateUnit === "half_hour") return Math.ceil(duration / (35 * MIN)) * per30Minutes;
  if (active.rateUnit === "hour") {
    const firstHourWithGrace = 70 * MIN;
    return duration <= firstHourWithGrace
      ? perHour
      : perHour + Math.ceil((duration - firstHourWithGrace) / (35 * MIN)) * per30Minutes;
  }
  return (duration / MIN) * perMinute;
};
