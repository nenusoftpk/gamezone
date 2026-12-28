export const payrollMonth = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

export const validPayrollMonth = (month) => typeof month === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(month);

export const payrollSummary = (employee, month, records = []) => {
  const salaryHistory = Array.isArray(employee.salaryHistory) ? employee.salaryHistory : [];
  const applicableSalary = salaryHistory
    .filter((entry) => entry.effectiveMonth <= month)
    .sort((left, right) => left.effectiveMonth.localeCompare(right.effectiveMonth))
    .pop();
  const configuredSalary = applicableSalary
    ? Number(applicableSalary.amount)
    : salaryHistory.length
      ? 0
      : Number(employee.monthlySalary || 0);
  const monthlySalary = Number.isFinite(configuredSalary) && configuredSalary > 0 ? configuredSalary : 0;
  const monthRecords = records.filter((entry) =>
    String(entry.employeeId) === String(employee.id) && entry.month === month);
  const amountFor = (type) => monthRecords
    .filter((entry) => entry.type === type)
    .reduce((sum, entry) => {
      const amount = Number(entry.amount);
      return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
    }, 0);
  const advances = amountFor("advance");
  const paid = amountFor("salary");
  return {
    monthlySalary,
    advances,
    paid,
    remaining: Math.max(0, monthlySalary - advances - paid),
  };
};
