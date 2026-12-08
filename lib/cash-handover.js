export const COLLECTION_TYPES = Object.freeze(["topup", "package", "session_payment", "credit_payment", "cafe_order"]);

export const cashCollectionAmount = (entry) => {
  const amount = Number(entry.type === "package" ? entry.paid ?? entry.amount ?? 0 : entry.amount ?? 0);
  return Number.isFinite(amount) && amount > 0 ? amount : 0;
};

export function getUnhandedCashEntries(ledger, handovers, user) {
  const records = Array.isArray(handovers) ? handovers : [];
  const employeeHandovers = records.filter((entry) => entry?.role === "employee");
  const employeeHandedIds = new Set(employeeHandovers
    .flatMap((entry) => Array.isArray(entry.entryIds) ? entry.entryIds.map(String) : []));

  if (user?.role === "employee") {
    const ownHandedIds = new Set(employeeHandovers
      .filter((entry) => entry.by === user.name)
      .flatMap((entry) => Array.isArray(entry.entryIds) ? entry.entryIds.map(String) : []));
    return (Array.isArray(ledger) ? ledger : []).filter((entry) => entry
      && COLLECTION_TYPES.includes(entry.type) && entry.method === "Cash"
      && entry.id !== undefined && entry.id !== null
      && entry.by === user.name && !ownHandedIds.has(String(entry.id)));
  }

  if (user?.role !== "admin") return [];
  const adminHandedIds = new Set(records
    .filter((entry) => entry?.role === "admin")
    .flatMap((entry) => Array.isArray(entry.entryIds) ? entry.entryIds.map(String) : []));
  return (Array.isArray(ledger) ? ledger : []).filter((entry) => entry
    && COLLECTION_TYPES.includes(entry.type) && entry.method === "Cash"
    && entry.id !== undefined && entry.id !== null
    && (entry.by === user.name || employeeHandedIds.has(String(entry.id)))
    && !adminHandedIds.has(String(entry.id)));
}
