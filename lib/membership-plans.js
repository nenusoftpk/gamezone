export const DAY = 86400000;

export const planBalance = (customer, now = Date.now()) =>
  (Array.isArray(customer?.membershipPlans) ? customer.membershipPlans : [])
    .filter((plan) => Number(plan.expiresAt) > now)
    .reduce((sum, plan) => sum + Math.max(0, Number(plan.remainingValue || 0)), 0);

export const applyPlanBalance = (customer, amount, now = Date.now()) => {
  let remaining = Math.max(0, Number(amount) || 0);
  if (!Array.isArray(customer.membershipPlans)) customer.membershipPlans = [];
  const payments = [];
  customer.membershipPlans
    .filter((plan) => Number(plan.expiresAt) > now && Number(plan.remainingValue) > 0)
    .sort((left, right) => Number(left.expiresAt) - Number(right.expiresAt))
    .forEach((plan) => {
      if (remaining <= 0) return;
      const available = Math.max(0, Number(plan.remainingValue) || 0);
      const used = Math.min(available, remaining);
      if (used <= 0) return;
      const ratio = plan.remainingMinutes > 0 ? used / available : 0;
      plan.remainingValue = Math.max(0, available - used);
      plan.remainingMinutes = Math.max(0, Math.round(Number(plan.remainingMinutes || 0) - Number(plan.remainingMinutes || 0) * ratio));
      remaining -= used;
      payments.push({ planId: plan.id, name: plan.name, amount: used });
    });
  customer.membershipPlans = customer.membershipPlans.filter((plan) =>
    Number(plan.expiresAt) > now && (Number(plan.remainingValue) > 0 || Number(plan.remainingMinutes) > 0));
  return { applied: amount - remaining, remaining, payments };
};
