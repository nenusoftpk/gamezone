import test from "node:test";
import assert from "node:assert/strict";
import { applyPlanBalance, planBalance } from "../lib/membership-plans.js";
import { payrollSummary } from "../lib/payroll.js";
import { shiftMetrics, shiftNameForEmployee } from "../lib/shift-performance.js";

test("membership plan balance is available and adjusted on checkout", () => {
  const now = Date.now();
  const customer = {
    membershipPlans: [
      { id: "plan-1", name: "1 Hour", remainingMinutes: 60, remainingValue: 1000, expiresAt: now + 86400000 },
    ],
  };
  assert.equal(planBalance(customer, now), 1000);
  const result = applyPlanBalance(customer, 400, now);
  assert.equal(result.applied, 400);
  assert.equal(result.remaining, 0);
  assert.equal(planBalance(customer, now), 600);
  assert.equal(customer.membershipPlans[0].remainingMinutes, 36);
});

test("expired membership plans are ignored", () => {
  const now = Date.now();
  const customer = {
    membershipPlans: [
      { id: "expired", remainingMinutes: 30, remainingValue: 500, expiresAt: now - 1 },
      { id: "active", remainingMinutes: 30, remainingValue: 500, expiresAt: now + 86400000 },
    ],
  };
  assert.equal(planBalance(customer, now), 500);
});

test("salary advance is deducted from remaining salary", () => {
  const employee = {
    id: "emp-1",
    salaryHistory: [{ effectiveMonth: "2026-12", amount: 50000 }],
  };
  const records = [
    { employeeId: "emp-1", month: "2026-12", type: "advance", amount: 10000 },
    { employeeId: "emp-1", month: "2026-12", type: "salary", amount: 5000 },
  ];
  assert.deepEqual(payrollSummary(employee, "2026-12", records), {
    monthlySalary: 50000,
    advances: 10000,
    paid: 5000,
    remaining: 35000,
  });

  test("shift activity is grouped by assigned shift name", () => {
    const employees = [
      { name: "Hina", shiftName: "Morning" },
      { name: "Zain", shiftName: "Evening" },
    ];
    const result = shiftMetrics({
      employees,
      sessions: [
        { by: "Hina", amount: 1000 },
        { by: "Zain", amount: 2000 },
      ],
      ledger: [
        { by: "Hina", type: "session_payment", amount: 500 },
        { by: "Zain", type: "topup", amount: 800 },
      ],
      cafeOrders: [],
      expenses: [],
      shifts: [
        { by: "Hina", shiftName: "Morning", expected: 1000, counted: 950 },
      ],
    });
    const morning = result.find((row) => row.name === "Morning");
    const evening = result.find((row) => row.name === "Evening");
    assert.equal(morning.sessionRevenue, 1000);
    assert.equal(morning.collectionAmount, 500);
    assert.equal(morning.shiftsClosed, 1);
    assert.equal(evening.sessionRevenue, 2000);
    assert.equal(evening.collectionAmount, 800);
    assert.equal(shiftNameForEmployee({ shift: "Night" }), "Night");
  });
});
