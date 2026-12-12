const monthsPerCycle = Object.freeze({ monthly: 1, quarterly: 3, yearly: 12 });

export function getBillingCycleMonths(cycle) {
  return monthsPerCycle[cycle] || null;
}

export function calculateSubscriptionExpiry(start, cycle) {
  const months = getBillingCycleMonths(cycle);
  if (!months || Number.isNaN(new Date(start).getTime())) {
    throw new Error("A valid start date and billing cycle are required");
  }
  const result = new Date(start);
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}
