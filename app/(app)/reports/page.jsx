"use client";
import { useEffect, useState } from "react";
import { useStore, money, dateStr, timeStr } from "@/lib/store";
import { Avatar, Icon, PageHead } from "@/components/ui";
import { shiftMetrics } from "@/lib/shift-performance";

const now = new Date();
const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
const fmtMonth = (date) => date.toLocaleDateString("en-PK", { month: "short" });
const rowsFor = (rows, key, amount) => {
  const grouped = rows.reduce((result, row) => {
    const label = key(row) || "Unassigned";
    if (!result[label]) result[label] = { count: 0, amount: 0 };
    result[label].count += 1;
    result[label].amount += amount(row);
    return result;
  }, {});
  return Object.entries(grouped).map(([label, value]) => ({ label, ...value }))
    .sort((a, b) => b.amount - a.amount);
};

export default function Reports() {
  const { db, say } = useStore();
  const [tab, setTab] = useState("overview");
  const [period, setPeriod] = useState("monthly");
  const [month, setMonth] = useState(currentMonth);
  const [year, setYear] = useState(String(now.getFullYear()));
  const [breakdown, setBreakdown] = useState("station");
  const [employeeId, setEmployeeId] = useState("all");
  const [lastUpdated, setLastUpdated] = useState(null);
  useEffect(() => {
    if (db) setLastUpdated(Date.now());
  }, [db]);
  if (!db) return null;

  const start = period === "monthly"
    ? new Date(`${month}-01T00:00:00`)
    : new Date(Number(year), 0, 1);
  const end = period === "monthly"
    ? new Date(start.getFullYear(), start.getMonth() + 1, 1)
    : new Date(Number(year) + 1, 0, 1);
  const inPeriod = (entry) => Number.isFinite(Number(entry.t)) && entry.t >= start.getTime() && entry.t < end.getTime();
  const sessions = db.sessions.filter(inPeriod);
  const ledger = db.ledger.filter(inPeriod);
  const cafeOrders = db.cafeOrders.filter(inPeriod);
  const expenses = db.expenses.filter(inPeriod);
  const closedShifts = (db.shifts || []).filter(inPeriod);
  const employees = db.employees.filter((employee) => String(employee.tenantId) === String(db.user.tenantId));
  const availableYears = Array.from(new Set([
    ...db.sessions, ...db.ledger, ...db.cafeOrders, ...db.expenses,
  ].map((entry) => new Date(Number(entry.t)).getFullYear()).filter(Number.isFinite).concat(now.getFullYear())))
    .sort((a, b) => b - a).map(String);
  const sessionRevenue = sessions.reduce((sum, session) => sum + Number(session.amount || 0), 0);
  const cafeRevenue = cafeOrders.reduce((sum, order) => sum + Number(order.total || 0), 0);
  const expenseTotal = expenses.reduce((sum, expense) => sum + Number(expense.amount || 0), 0);
  const cashCollected = ledger.filter((entry) => ["topup", "package", "session_payment", "credit_payment", "cafe_order"].includes(entry.type))
    .reduce((sum, entry) => sum + Number(entry.amount || 0), 0);
  const rangeLabel = period === "monthly"
    ? start.toLocaleDateString("en-PK", { month: "long", year: "numeric" })
    : year;

  const staffMetrics = (() => {
    const metrics = new Map();
    const get = (name) => {
      const key = name || "Unassigned";
      if (!metrics.has(key)) metrics.set(key, {
        name: key, sessions: 0, sessionRevenue: 0, topups: 0, topupAmount: 0,
        checkouts: 0, checkoutAmount: 0, cafeOrders: 0, cafeAmount: 0, expenses: 0, expenseAmount: 0,
      });
      return metrics.get(key);
    };
    sessions.forEach((session) => {
      const row = get(session.by);
      row.sessions += 1;
      row.sessionRevenue += Number(session.amount || 0);
    });
    ledger.forEach((entry) => {
      if (entry.type === "topup" || entry.type === "package") {
        const row = get(entry.by);
        row.topups += 1;
        row.topupAmount += Number(entry.type === "package" ? entry.paid || entry.amount || 0 : entry.amount || 0);
      } else if (entry.type === "session_payment") {
        const row = get(entry.by);
        row.checkouts += 1;
        row.checkoutAmount += Number(entry.amount || 0);
      }
    });
    cafeOrders.forEach((order) => {
      const row = get(order.by);
      row.cafeOrders += 1;
      row.cafeAmount += Number(order.total || 0);
    });
    expenses.forEach((expense) => {
      const row = get(expense.by);
      row.expenses += 1;
      row.expenseAmount += Number(expense.amount || 0);
    });
    return employees.map((employee) => metrics.get(employee.name) || {
      name: employee.name, sessions: 0, sessionRevenue: 0, topups: 0, topupAmount: 0,
      checkouts: 0, checkoutAmount: 0, cafeOrders: 0, cafeAmount: 0, expenses: 0, expenseAmount: 0,
    }).concat([...metrics.values()].filter((row) => !employees.some((employee) => employee.name === row.name)))
      .sort((a, b) => (b.sessionRevenue + b.topupAmount + b.checkoutAmount + b.cafeAmount) - (a.sessionRevenue + a.topupAmount + a.checkoutAmount + a.cafeAmount));
  })();
  const staffTotals = staffMetrics.reduce((totals, row) => {
    ["sessions", "sessionRevenue", "topups", "topupAmount", "checkouts", "checkoutAmount", "cafeOrders", "cafeAmount", "expenses", "expenseAmount"]
      .forEach((key) => { totals[key] += row[key]; });
    return totals;
  }, { sessions: 0, sessionRevenue: 0, topups: 0, topupAmount: 0, checkouts: 0, checkoutAmount: 0, cafeOrders: 0, cafeAmount: 0, expenses: 0, expenseAmount: 0 });
  const shiftReport = shiftMetrics({
    employees,
    sessions,
    ledger,
    cafeOrders,
    expenses,
    shifts: closedShifts,
  });

  const selectedEmployee = employeeId === "all" ? null : staffMetrics.find((employee) => String(employee.id) === employeeId || employee.name === employeeId);
  const selectedName = selectedEmployee?.name;
  const activityRows = [
    ...sessions.map((session) => ({
      id: `session-${session.id}`, t: session.t, type: "Game session",
      details: `${session.station} · ${session.game} · ${session.minutes || 0} min`,
      amount: Number(session.amount || 0), by: session.by,
    })),
    ...ledger.filter((entry) => ["topup", "package", "session_payment"].includes(entry.type)).map((entry) => ({
      id: `ledger-${entry.id}`, t: entry.t,
      type: entry.type === "session_payment" ? "Session checkout" : entry.type === "package" ? "Package payment" : "Wallet top-up",
      details: `${entry.method || "—"}${entry.no ? ` · ${entry.no}` : ""}`,
      amount: Number(entry.type === "package" ? entry.paid || entry.amount || 0 : entry.amount || 0), by: entry.by,
    })),
    ...cafeOrders.map((order) => ({
      id: `cafe-${order.id}`, t: order.t, type: "Cafe order",
      details: (order.items || []).map((item) => `${item.name} × ${item.quantity}`).join(", ") || "Cafe sale",
      amount: Number(order.total || 0), by: order.by,
    })),
    ...expenses.map((expense) => ({
      id: `expense-${expense.id}`, t: expense.t, type: "Expense",
      details: `${expense.category} · ${expense.description}`, amount: -Number(expense.amount || 0), by: expense.by,
    })),
  ].filter((row) => !selectedName || row.by === selectedName)
    .sort((a, b) => b.t - a.t);

  const breakdownRows = breakdown === "station"
    ? rowsFor(sessions, (session) => session.station, (session) => Number(session.amount || 0))
    : breakdown === "game"
      ? rowsFor(sessions, (session) => session.game, (session) => Number(session.amount || 0))
      : rowsFor(ledger.filter((entry) => ["topup", "package", "session_payment", "credit_payment", "cafe_order"].includes(entry.type)),
        (entry) => entry.method, (entry) => Number(entry.amount || 0));

  const trend = period === "yearly"
    ? Array.from({ length: 12 }, (_, index) => new Date(Number(year), index, 1))
      .map((date) => ({
        label: fmtMonth(date),
        sales: [...sessions.filter((row) => new Date(row.t).getMonth() === date.getMonth()), ...cafeOrders.filter((row) => new Date(row.t).getMonth() === date.getMonth())]
          .reduce((sum, row) => sum + Number(row.amount ?? row.total ?? 0), 0),
        costs: expenses.filter((row) => new Date(row.t).getMonth() === date.getMonth()).reduce((sum, row) => sum + Number(row.amount || 0), 0),
      }))
    : Array.from({ length: new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate() }, (_, index) => index + 1)
      .reduce((weeks, day) => {
        const index = Math.floor((day - 1) / 7);
        if (!weeks[index]) weeks[index] = { label: `Week ${index + 1}`, sales: 0, costs: 0 };
        const sameDay = (row) => {
          const date = new Date(row.t);
          return date.getDate() === day;
        };
        weeks[index].sales += sessions.filter(sameDay).reduce((sum, row) => sum + Number(row.amount || 0), 0)
          + cafeOrders.filter(sameDay).reduce((sum, row) => sum + Number(row.total || 0), 0);
        weeks[index].costs += expenses.filter(sameDay).reduce((sum, row) => sum + Number(row.amount || 0), 0);
        return weeks;
      }, []);
  const maxTrend = Math.max(1, ...trend.map((item) => Math.max(item.sales, item.costs)));

  const exportCsv = () => {
    let headings, values;
    if (tab === "employees") {
      headings = ["Employee", "Sessions", "Session revenue", "Top-ups", "Top-up amount", "Checkouts", "Checkout amount", "Cafe orders", "Cafe sales", "Expenses", "Expense amount"];
      values = staffMetrics.map((row) => [row.name, row.sessions, row.sessionRevenue, row.topups, row.topupAmount, row.checkouts, row.checkoutAmount, row.cafeOrders, row.cafeAmount, row.expenses, row.expenseAmount]);
    } else if (tab === "shifts") {
      headings = ["Shift", "Assigned employees", "Sessions", "Game revenue", "Collections", "Collection amount", "Cafe orders", "Cafe sales", "Expense entries", "Expense amount", "Shifts closed", "Expected cash", "Counted cash"];
      values = shiftReport.map((row) => [row.name, row.employees.join("; "), row.sessions, row.sessionRevenue, row.collections, row.collectionAmount, row.cafeOrders, row.cafeSales, row.expenses, row.expenseAmount, row.shiftsClosed, row.expectedCash, row.countedCash]);
    } else if (tab === "breakdown") {
      headings = [breakdown === "station" ? "Station" : breakdown === "game" ? "Game" : "Payment method", "Transactions", "Amount"];
      values = breakdownRows.map((row) => [row.label, row.count, row.amount]);
    } else if (tab === "cafe") {
      headings = ["Product", "In stock", "Reorder at", "Selling price", "Status"];
      values = db.cafeStock.map((item) => [item.n, item.q, item.min, item.price, item.q < item.min ? "Reorder" : "OK"]);
    } else {
      headings = ["Date", "Type", "Details", "Employee", "Amount"];
      values = activityRows.map((row) => [dateStr(row.t), row.type, row.details, row.by, row.amount]);
    }
    const content = [headings, ...values].map((row) => row.map((cell) => `"${String(cell ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `report-${tab}-${period === "monthly" ? month : year}.csv`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
    say("Report exported");
  };

  const tabs = [["overview", "Overview", "chart"], ["employees", "Employee report", "users"], ["shifts", "Shift report", "clock"], ["breakdown", "Revenue breakdown", "grid"], ["cafe", "Cafe stock", "box"]];
  const tableTitle = breakdown === "station" ? "Revenue by station" : breakdown === "game" ? "Revenue by game" : "Collections by payment method";
  return (
    <>
      <PageHead title="Reports" sub="Track monthly and yearly performance across revenue, staff and operations">
        <button className="btn" onClick={exportCsv}><Icon n="download" size={16} />Export CSV</button>
      </PageHead>

      <section className="report-controls" aria-label="Report period">
        <div className="report-period-switch" role="group" aria-label="Period type">
          <button type="button" className={period === "monthly" ? "on" : ""} aria-pressed={period === "monthly"} onClick={() => setPeriod("monthly")}>Monthly</button>
          <button type="button" className={period === "yearly" ? "on" : ""} aria-pressed={period === "yearly"} onClick={() => setPeriod("yearly")}>Yearly</button>
        </div>
        <label className="report-period-field">{period === "monthly" ? "Select month" : "Select year"}
          {period === "monthly"
            ? <input type="month" value={month} onChange={(event) => { if (event.target.value) setMonth(event.target.value); }} />
            : <select value={year} onChange={(event) => setYear(event.target.value)}>{availableYears.map((value) => <option key={value}>{value}</option>)}</select>}
        </label>
        <span className="report-period-caption"><Icon n="clock" size={15} />Showing {rangeLabel}</span>
        <span className="report-live-status"><i />Live · auto-sync · updated {lastUpdated ? timeStr(lastUpdated) : "…"}</span>
      </section>

      <nav className="report-tabs" aria-label="Report sections">
        {tabs.map(([key, label, icon]) => <button key={key} type="button" className={tab === key ? "on" : ""} aria-pressed={tab === key} onClick={() => setTab(key)}>
          <span className="report-tab-icon"><Icon n={icon} size={16} /></span>{label}
        </button>)}
      </nav>

      {tab === "overview" && <>
        <div className="kpis report-kpis">
          <div className="kpi"><span>Game revenue</span><b>{money(sessionRevenue)}</b><small>{sessions.length} sessions in this period</small></div>
          <div className="kpi"><span>Cafe sales</span><b>{money(cafeRevenue)}</b><small>{cafeOrders.length} cafe orders</small></div>
          <div className="kpi"><span>Cash collected</span><b>{money(cashCollected)}</b><small>Includes wallet and checkout collections</small></div>
          <div className="kpi"><span>Operating expenses</span><b>{money(expenseTotal)}</b><small>Net sales: {money(sessionRevenue + cafeRevenue - expenseTotal)}</small></div>
        </div>
        <section className="report-chart panel">
          <div className="report-section-heading"><div><h2>Sales & expenses</h2><p>{period === "yearly" ? "Month-by-month" : "Week-by-week"} performance for {rangeLabel}</p></div><div className="report-legend"><span><i className="sales-dot" />Sales</span><span><i className="costs-dot" />Expenses</span></div></div>
          {trend.every((item) => item.sales === 0 && item.costs === 0)
            ? <div className="report-empty">No sales or expenses recorded for this period yet.</div>
            : <div className="report-bars">{trend.map((item) => <div className="report-bar-group" key={item.label} title={`${item.label}: sales ${money(item.sales)}, expenses ${money(item.costs)}`}>
              <div className="report-bar-pair"><i className="report-bar-sales" style={{ height: `${Math.max(item.sales ? 4 : 0, item.sales / maxTrend * 100)}%` }} /><i className="report-bar-costs" style={{ height: `${Math.max(item.costs ? 4 : 0, item.costs / maxTrend * 100)}%` }} /></div>
              <small>{item.label}</small>
            </div>)}</div>}
        </section>
        <section className="report-summary-grid">
          <div className="panel report-summary-card"><div className="report-section-heading"><div><h2>Revenue by station</h2><p>Best performing stations</p></div></div>
            <div className="report-rank-list">{rowsFor(sessions, (session) => session.station, (session) => Number(session.amount || 0)).slice(0, 5).map((row, index) => <div className="report-rank-row" key={row.label}><span className="report-rank-number">{String(index + 1).padStart(2, "0")}</span><b>{row.label}</b><span>{row.count} sessions</span><strong>{money(row.amount)}</strong></div>)}
              {!sessions.length && <div className="report-empty">No game sessions for this period.</div>}</div>
          </div>
          <div className="panel report-summary-card"><div className="report-section-heading"><div><h2>Team activity</h2><p>Employee performance this period</p></div></div>
            <div className="report-rank-list">{staffMetrics.slice(0, 5).map((row) => <div className="report-team-row" key={row.name}><Avatar name={row.name} /><b>{row.name}</b><span>{row.sessions} sessions · {row.topups + row.checkouts + row.cafeOrders} sales</span></div>)}
              {!staffMetrics.length && <div className="report-empty">No employees in this branch.</div>}</div>
          </div>
        </section>
      </>}

      {tab === "employees" && <>
        <div className="report-employee-intro"><div><span className="report-eyebrow">STAFF PERFORMANCE</span><h2>Employee activity report</h2><p>See each team member's sessions, collections, cafe sales and recorded expenses.</p></div>
          <label>Employee detail<select value={employeeId} onChange={(event) => setEmployeeId(event.target.value)}><option value="all">All employees</option>{staffMetrics.map((employee) => <option key={employee.name} value={employee.name}>{employee.name}</option>)}</select></label>
        </div>
        <div className="panel report-table-panel"><table>
          <thead><tr><th>Employee</th><th className="r">Sessions</th><th className="r">Game revenue</th><th className="r">Top-ups</th><th className="r">Top-up total</th><th className="r">Checkouts</th><th className="r">Collected</th><th className="r">Cafe orders</th><th className="r">Cafe sales</th><th className="r">Expense entries</th><th className="r">Expense total</th></tr></thead>
          <tbody>{staffMetrics.map((row) => <tr key={row.name} className={selectedName === row.name ? "report-selected-row" : ""}><td><div className="report-person"><Avatar name={row.name} /><b>{row.name}</b></div></td><td className="r">{row.sessions}</td><td className="r">{money(row.sessionRevenue)}</td><td className="r">{row.topups}</td><td className="r">{money(row.topupAmount)}</td><td className="r">{row.checkouts}</td><td className="r">{money(row.checkoutAmount)}</td><td className="r">{row.cafeOrders}</td><td className="r">{money(row.cafeAmount)}</td><td className="r">{row.expenses}</td><td className="r">{money(row.expenseAmount)}</td></tr>)}
            {staffMetrics.length > 0 && <tr className="report-total-row"><td><b>Team total</b></td><td className="r"><b>{staffTotals.sessions}</b></td><td className="r"><b>{money(staffTotals.sessionRevenue)}</b></td><td className="r"><b>{staffTotals.topups}</b></td><td className="r"><b>{money(staffTotals.topupAmount)}</b></td><td className="r"><b>{staffTotals.checkouts}</b></td><td className="r"><b>{money(staffTotals.checkoutAmount)}</b></td><td className="r"><b>{staffTotals.cafeOrders}</b></td><td className="r"><b>{money(staffTotals.cafeAmount)}</b></td><td className="r"><b>{staffTotals.expenses}</b></td><td className="r"><b>{money(staffTotals.expenseAmount)}</b></td></tr>}
            {!staffMetrics.length && <tr><td colSpan="11" className="empty">No employee activity to report for this period.</td></tr>}</tbody>
        </table></div>
        <section className="panel report-activity">
          <div className="report-section-heading"><div><h2>{selectedName ? `${selectedName} · Activity detail` : "Employee activity detail"}</h2><p>{activityRows.length} transactions recorded in {rangeLabel}</p></div></div>
          <table><thead><tr><th>Date & time</th><th>Activity</th><th>Details</th><th>Recorded by</th><th className="r">Amount</th></tr></thead>
            <tbody>{activityRows.map((row) => <tr key={row.id}><td>{dateStr(row.t)} · {timeStr(row.t)}</td><td><span className="report-activity-type">{row.type}</span></td><td>{row.details}</td><td>{row.by || "—"}</td><td className={`r ${row.amount < 0 ? "neg" : "pos"}`}><b>{money(Math.abs(row.amount))}</b></td></tr>)}
              {!activityRows.length && <tr><td colSpan="5" className="empty">No staff activity has been recorded for this selection.</td></tr>}</tbody>
          </table>
        </section>
      </>}

      {tab === "shifts" && <section className="panel report-breakdown">
        <div className="report-section-heading"><div><h2>Shift-wise performance</h2><p>Separate progress for Morning, Evening, Night or admin-created shifts in {rangeLabel}</p></div></div>
        <table>
          <thead><tr><th>Shift</th><th>Assigned employees</th><th className="r">Sessions</th><th className="r">Game revenue</th><th className="r">Collections</th><th className="r">Collection amount</th><th className="r">Cafe sales</th><th className="r">Expenses</th><th className="r">Shifts closed</th><th className="r">Cash difference</th></tr></thead>
          <tbody>{shiftReport.map((row) => <tr key={row.name}>
            <td><b>{row.name}</b></td>
            <td>{row.employees.join(", ") || "—"}</td>
            <td className="r">{row.sessions}</td><td className="r">{money(row.sessionRevenue)}</td>
            <td className="r">{row.collections}</td><td className="r">{money(row.collectionAmount)}</td>
            <td className="r">{money(row.cafeSales)}</td><td className="r">{money(row.expenseAmount)}</td>
            <td className="r">{row.shiftsClosed}</td><td className="r"><b>{money(row.countedCash - row.expectedCash)}</b></td>
          </tr>)}
            {!shiftReport.length && <tr><td colSpan="10" className="empty">No shift activity has been recorded for this period.</td></tr>}</tbody>
        </table>
      </section>}

      {tab === "breakdown" && <section className="panel report-breakdown">
        <div className="report-section-heading"><div><h2>{tableTitle}</h2><p>Filtered to {rangeLabel}</p></div>
          <div className="report-breakdown-switch" role="group" aria-label="Breakdown type">{[["station", "Station"], ["game", "Game"], ["method", "Payment method"]].map(([key, label]) => <button key={key} className={breakdown === key ? "on" : ""} onClick={() => setBreakdown(key)}>{label}</button>)}</div>
        </div>
        <table><thead><tr><th>{breakdown === "station" ? "Station" : breakdown === "game" ? "Game" : "Payment method"}</th><th className="r">Transactions</th><th className="r">Amount</th><th>Share</th></tr></thead>
          <tbody>{breakdownRows.map((row) => <tr key={row.label}><td><b>{row.label}</b></td><td className="r">{row.count}</td><td className="r"><b>{money(row.amount)}</b></td><td><div className="prog"><i style={{ width: `${breakdownRows[0]?.amount ? row.amount / breakdownRows[0].amount * 100 : 0}%` }} /></div></td></tr>)}
            {breakdownRows.length > 0 && <tr><td><b>Total</b></td><td className="r">{breakdownRows.reduce((sum, row) => sum + row.count, 0)}</td><td className="r"><b>{money(breakdownRows.reduce((sum, row) => sum + row.amount, 0))}</b></td><td /></tr>}
            {!breakdownRows.length && <tr><td colSpan="4" className="empty">No records for this report and period.</td></tr>}</tbody>
        </table>
      </section>}

      {tab === "cafe" && <section className="panel report-breakdown">
        <div className="report-section-heading"><div><h2>Cafe stock overview</h2><p>Current stock levels · {cafeOrders.length} orders and {money(cafeRevenue)} sales in {rangeLabel}</p></div></div>
        <table><thead><tr><th>Product</th><th className="r">In stock</th><th className="r">Reorder at</th><th className="r">Selling price</th><th>Status</th></tr></thead>
          <tbody>{db.cafeStock.map((item) => <tr key={item.n}><td><b>{item.n}</b></td><td className="r">{item.q}</td><td className="r">{item.min}</td><td className="r">{money(item.price)}</td><td><span className={`badge ${item.q < item.min ? "low" : "live"}`}>{item.q < item.min ? "Reorder" : "In stock"}</span></td></tr>)}
            {!db.cafeStock.length && <tr><td colSpan="5" className="empty">No cafe stock has been added.</td></tr>}</tbody>
        </table>
      </section>}
    </>
  );
}
