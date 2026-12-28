export const shiftNameForEmployee = (employee) =>
  typeof employee?.shiftName === "string" && employee.shiftName.trim()
    ? employee.shiftName.trim()
    : typeof employee?.shift === "string" && employee.shift.trim() && employee.shift !== "Unassigned"
      ? employee.shift.trim()
      : "Unassigned";

export const shiftMetrics = ({ employees = [], sessions = [], ledger = [], cafeOrders = [], expenses = [], shifts = [] }) => {
  const employeeShift = new Map(employees.map((employee) => [employee.name, shiftNameForEmployee(employee)]));
  const names = new Set(["Unassigned", ...employees.map((employee) => shiftNameForEmployee(employee))]);
  const metrics = new Map([...names].map((name) => [name, {
    name, employees: [], sessions: 0, sessionRevenue: 0, collections: 0,
    collectionAmount: 0, cafeOrders: 0, cafeSales: 0, expenses: 0, expenseAmount: 0,
    shiftsClosed: 0, expectedCash: 0, countedCash: 0,
  }]));

  employees.forEach((employee) => {
    const name = shiftNameForEmployee(employee);
    if (!metrics.get(name).employees.includes(employee.name)) metrics.get(name).employees.push(employee.name);
  });
  sessions.forEach((entry) => {
    const name = employeeShift.get(entry.by) || "Unassigned";
    if (!metrics.has(name)) metrics.set(name, { name, employees: [], sessions: 0, sessionRevenue: 0, collections: 0, collectionAmount: 0, cafeOrders: 0, cafeSales: 0, expenses: 0, expenseAmount: 0, shiftsClosed: 0, expectedCash: 0, countedCash: 0 });
    metrics.get(name).sessions += 1;
    metrics.get(name).sessionRevenue += Number(entry.amount || 0);
  });
  ledger.forEach((entry) => {
    if (!["topup", "package", "session_payment", "credit_payment", "cafe_order"].includes(entry.type)) return;
    const name = employeeShift.get(entry.by) || "Unassigned";
    if (!metrics.has(name)) return;
    metrics.get(name).collections += 1;
    metrics.get(name).collectionAmount += Number(entry.type === "package" ? entry.paid || entry.amount || 0 : entry.amount || 0);
  });
  cafeOrders.forEach((entry) => {
    const name = employeeShift.get(entry.by) || "Unassigned";
    if (!metrics.has(name)) return;
    metrics.get(name).cafeOrders += 1;
    metrics.get(name).cafeSales += Number(entry.total || 0);
  });
  expenses.forEach((entry) => {
    const name = employeeShift.get(entry.by) || "Unassigned";
    if (!metrics.has(name)) return;
    metrics.get(name).expenses += 1;
    metrics.get(name).expenseAmount += Number(entry.amount || 0);
  });
  shifts.forEach((entry) => {
    const name = typeof entry.shiftName === "string" && entry.shiftName.trim()
      ? entry.shiftName.trim()
      : employeeShift.get(entry.by) || "Unassigned";
    if (!metrics.has(name)) metrics.set(name, { name, employees: [], sessions: 0, sessionRevenue: 0, collections: 0, collectionAmount: 0, cafeOrders: 0, cafeSales: 0, expenses: 0, expenseAmount: 0, shiftsClosed: 0, expectedCash: 0, countedCash: 0 });
    const row = metrics.get(name);
    row.shiftsClosed += 1;
    row.expectedCash += Number(entry.expected || 0);
    row.countedCash += Number(entry.counted || 0);
  });
  return [...metrics.values()].sort((left, right) =>
    (right.sessionRevenue + right.collectionAmount + right.cafeSales) - (left.sessionRevenue + left.collectionAmount + left.cafeSales));
};
