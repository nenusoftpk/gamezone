"use client";
import { useState } from "react";
import { dateStr, money, timeStr, useStore } from "@/lib/store";
import { payrollMonth, payrollSummary, validPayrollMonth } from "@/lib/payroll";
import { Avatar, Icon, Modal, PageHead } from "@/components/ui";

const EMPTY_EMPLOYEE = { name: "", username: "", password: "" };

export default function Employees() {
  const { db, say, createEmployee, toggleEmployee, setAccountPassword, setEmployeeSalary, recordSalaryAdvance, payEmployeeSalary, createShift, assignEmployeeShift } = useStore();
  const [add, setAdd] = useState(false), [form, setForm] = useState(EMPTY_EMPLOYEE);
  const [resetting, setResetting] = useState(null), [password, setPassword] = useState(""), [confirm, setConfirm] = useState(""), [error, setError] = useState("");
  const [month, setMonth] = useState(() => payrollMonth()), [salaryEditor, setSalaryEditor] = useState(null);
  const [salaryAmount, setSalaryAmount] = useState(""), [effectiveMonth, setEffectiveMonth] = useState("");
  const [payrollAction, setPayrollAction] = useState(null), [paymentAmount, setPaymentAmount] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("Cash"), [paymentReference, setPaymentReference] = useState("");
  const [paymentNote, setPaymentNote] = useState(""), [payrollError, setPayrollError] = useState("");
  const [shiftManager, setShiftManager] = useState(false), [shiftName, setShiftName] = useState("");
  const [shiftUsername, setShiftUsername] = useState("");
  if (!db) return null;

  const employees = db.employees.filter((employee) => employee.tenantId === db.user.tenantId);
  const activeCount = employees.filter((employee) => employee.on).length;
  const shiftCount = new Set(employees.map((employee) => employee.shift).filter(Boolean)).size;
  const accountFor = (employee) => db.accounts.find((account) => account.employeeId === employee.id);
  const summaryFor = (employee) => payrollSummary(employee, month, db.payroll || []);
  const payrollTotal = employees.reduce((sum, employee) => sum + summaryFor(employee).monthlySalary, 0);
  const payrollRemaining = employees.reduce((sum, employee) => sum + summaryFor(employee).remaining, 0);
  const employeeIds = new Set(employees.map((employee) => String(employee.id)));
  const transactions = (db.payroll || []).filter((entry) => entry.month === month && employeeIds.has(String(entry.employeeId)))
    .sort((left, right) => right.t - left.t);
  const shiftProfiles = (db.shiftProfiles || []).filter((profile) => profile.on !== false);
  const create = async () => {
    if (db.accounts.some((account) => account.username.toLowerCase() === form.username.trim().toLowerCase())) return setError("That username is already in use.");
    if (form.password.length < 8) return setError("Password must be at least 8 characters.");
    if (!await createEmployee({ ...form, name: form.name.trim(), username: form.username.trim() })) return setError("Unable to create employee account.");
    setAdd(false); setForm(EMPTY_EMPLOYEE); setError(""); say("Employee account created");
  };
  const savePassword = async () => {
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    const result = await setAccountPassword(accountFor(resetting)?.id, password);
    if (result) return setError(result);
    setResetting(null); setPassword(""); setConfirm(""); setError(""); say("Employee password changed");
  };
  const closeReset = () => { setResetting(null); setPassword(""); setConfirm(""); setError(""); };
  const openSalaryEditor = (employee) => {
    setSalaryEditor(employee);
    setSalaryAmount(String(summaryFor(employee).monthlySalary || ""));
    setEffectiveMonth(month);
    setPayrollError("");
  };
  const saveSalary = async () => {
    if (!salaryEditor || !Number.isFinite(Number(salaryAmount)) || Number(salaryAmount) <= 0 || !validPayrollMonth(effectiveMonth)) return;
    if (!await setEmployeeSalary(salaryEditor.id, Number(salaryAmount), effectiveMonth)) {
      setPayrollError("Unable to save the monthly salary.");
      return;
    }
    setSalaryEditor(null);
    say("Monthly salary updated");
  };
  const openPayrollAction = (employee, type) => {
    setPayrollAction({ employee, type });
    setPaymentAmount("");
    setPaymentMethod("Cash");
    setPaymentReference("");
    setPaymentNote("");
    setPayrollError("");
  };
  const activePayrollSummary = payrollAction ? summaryFor(payrollAction.employee) : null;
  const validPayment = paymentAmount !== "" && Number.isFinite(Number(paymentAmount)) && Number(paymentAmount) > 0
    && Number(paymentAmount) <= (activePayrollSummary?.remaining || 0)
    && (paymentMethod === "Cash" || !!paymentReference.trim());
  const savePayrollPayment = async () => {
    if (!payrollAction || !validPayment) return;
    const { employee, type } = payrollAction;
    const result = type === "advance"
      ? await recordSalaryAdvance(employee.id, Number(paymentAmount), month, paymentMethod, paymentReference.trim(), paymentNote.trim())
      : await payEmployeeSalary(employee.id, Number(paymentAmount), month, paymentMethod, paymentReference.trim(), paymentNote.trim());
    if (!result) {
      setPayrollError("Unable to record the payment. Check the remaining salary and try again.");
      return;
    }
    setPayrollAction(null);
    say(type === "advance" ? "Salary advance recorded and deducted from this month's salary" : "Salary payment recorded");
  };
  const saveShift = async () => {
    if (!shiftName.trim()) return;
    if (!await createShift(shiftName.trim(), shiftUsername.trim())) {
      setPayrollError("Unable to create shift. The name or username may already be used.");
      return;
    }
    setShiftName("");
    setShiftUsername("");
    say("Shift created");
  };

  return (
    <>
      <PageHead title="Employees" sub="Manage employee accounts, monthly salaries and salary payments">
        <label>Payroll month<input type="month" value={month} onChange={(event) => setMonth(event.target.value)} /></label>
        <button className="btn" onClick={() => { setPayrollError(""); setShiftManager(true); }}>Manage shifts</button>
        <button className="btn primary" onClick={() => { setError(""); setAdd(true); }}><Icon n="plus" size={16} />Add employee</button>
      </PageHead>
      <div className="employee-overview">
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-total"><Icon n="users" size={20} /></span><div><small>Team members</small><b>{employees.length}</b><span>Employee accounts</span></div></div>
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-active"><Icon n="shield" size={20} /></span><div><small>Active accounts</small><b>{activeCount}</b><span>Ready for their shift</span></div></div>
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-shifts"><Icon n="clock" size={20} /></span><div><small>Shifts covered</small><b>{shiftCount}</b><span>Assigned shift schedules</span></div></div>
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-total"><Icon n="wallet" size={20} /></span><div><small>Monthly payroll</small><b>{money(payrollTotal)}</b><span>{month}</span></div></div>
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-active"><Icon n="wallet" size={20} /></span><div><small>Salary remaining</small><b>{money(payrollRemaining)}</b><span>After advances and payments</span></div></div>
      </div>
      <section className="panel employee-directory">
        <div className="employee-directory-head"><div><h2>Employee directory</h2><p>Review account access, shift assignments and refund permissions.</p></div><span className="employee-count"><Icon n="users" size={15} />{employees.length} {employees.length === 1 ? "employee" : "employees"}</span></div>
        {error && !add && !resetting && <div className="employee-alert" role="alert"><Icon n="alert" size={16} />{error}</div>}
        <table className="employee-table">
          <thead><tr><th>Employee</th><th>Username</th><th>Role</th><th>Shift</th><th className="r">Refund limit</th><th className="r">Monthly salary</th><th className="r">Advances</th><th className="r">Paid</th><th className="r">Remaining</th><th>Account</th><th className="r">Actions</th></tr></thead>
          <tbody>{employees.length ? employees.map((employee) => {
            const summary = summaryFor(employee);
            return <tr key={employee.id}>
              <td><div className="cell employee-profile"><Avatar name={employee.name} /><span><b>{employee.name}</b><small>Cashier account</small></span></div></td>
              <td><span className="employee-username">{accountFor(employee)?.username || "—"}</span></td>
              <td><span className="employee-role">{employee.role}</span></td>
              <td><select value={employee.shiftId || ""} onChange={async (event) => {
                if (!await assignEmployeeShift(employee.id, event.target.value)) setError("Unable to assign this shift.");
                else setError("");
              }} aria-label={`Assign shift for ${employee.name}`}>
                <option value="">Unassigned</option>
                {shiftProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.name}{profile.username ? ` · ${profile.username}` : ""}</option>)}
              </select></td>
              <td className="r"><b className="employee-limit">{money(employee.limit)}</b></td>
              <td className="r"><b>{summary.monthlySalary ? money(summary.monthlySalary) : "Not set"}</b></td>
              <td className="r">{money(summary.advances)}</td><td className="r">{money(summary.paid)}</td><td className="r"><b>{money(summary.remaining)}</b></td>
              <td><div className="employee-access"><span className={"badge " + (employee.on ? "live" : "low")}>{employee.on ? "Active" : "Suspended"}</span><button className={"switch" + (employee.on ? " on" : "")} onClick={async () => { if (!await toggleEmployee(employee.id)) setError("Unable to update employee account."); else setError(""); }} aria-label={employee.on ? `Suspend ${employee.name}` : `Activate ${employee.name}`} aria-pressed={employee.on} /></div></td>
              <td className="r"><div className="head-actions"><button className="btn sm" onClick={() => openSalaryEditor(employee)}>Set salary</button><button className="btn sm" disabled={summary.remaining <= 0} onClick={() => openPayrollAction(employee, "advance")}>Advance</button><button className="btn sm" disabled={summary.remaining <= 0} onClick={() => openPayrollAction(employee, "salary")}>Pay salary</button><button className="btn sm employee-password-button" onClick={() => { setResetting(employee); setError(""); }}><Icon n="key" size={15} />Password</button></div></td>
            </tr>;
          }) : <tr><td colSpan="11"><div className="employee-empty"><span className="employee-empty-icon"><Icon n="users" size={21} /></span><b>No employees yet</b><span>Add an employee account to manage shift access and refund limits.</span><button type="button" className="btn sm primary" onClick={() => { setError(""); setAdd(true); }}><Icon n="plus" size={15} />Add employee</button></div></td></tr>}</tbody>
        </table>
      </section>
      <section className="panel employee-directory">
        <div className="employee-directory-head"><div><h2>Salary & advance history</h2><p>Records for {month}; advances are deducted from the month's remaining salary.</p></div><span className="employee-count">{transactions.length} record{transactions.length === 1 ? "" : "s"}</span></div>
        <table className="employee-table">
          <thead><tr><th>Date</th><th>Employee</th><th>Type</th><th>Payment method</th><th>Reference / note</th><th>Recorded by</th><th className="r">Amount</th></tr></thead>
          <tbody>{transactions.map((entry) => <tr key={entry.id}>
            <td>{dateStr(entry.t)} · {timeStr(entry.t)}</td>
            <td>{employees.find((employee) => String(employee.id) === String(entry.employeeId))?.name || "Employee"}</td>
            <td><span className={"badge " + (entry.type === "advance" ? "low" : "live")}>{entry.type === "advance" ? "Salary advance" : "Salary paid"}</span></td>
            <td>{entry.method}</td><td>{[entry.ref, entry.note].filter(Boolean).join(" · ") || "—"}</td><td>{entry.by}</td><td className="r"><b>{money(entry.amount)}</b></td>
          </tr>)}
            {!transactions.length && <tr><td colSpan="7" className="empty">No salary or advance payments recorded for this month.</td></tr>}</tbody>
        </table>
      </section>
      {add && <Modal title="Add employee" onClose={() => { setAdd(false); setError(""); }} foot={<><button className="btn" onClick={() => { setAdd(false); setError(""); }}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || !form.username.trim() || form.password.length < 8} onClick={create}>Create account</button></>}>
        <label>Full name<input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label>Username<input autoComplete="username" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label>
        <label>Initial password<input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
        {error && <div className="callout warn" role="alert">{error}</div>}
      </Modal>}
      {resetting && <Modal title={`Change password · ${resetting.name}`} onClose={closeReset} foot={<><button className="btn" onClick={closeReset}>Cancel</button><button className="btn primary" disabled={password.length < 8 || !confirm} onClick={savePassword}>Save password</button></>}>
        <p className="muted">Set a new password for username <b>{accountFor(resetting)?.username}</b>.</p>
        <label>New password<input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} /></label>
        <label>Confirm new password<input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} minLength={8} /></label>
        {error && <div className="callout warn" role="alert">{error}</div>}
      </Modal>}
      {shiftManager && <Modal title="Manage shifts" onClose={() => setShiftManager(false)}
        foot={<button className="btn" onClick={() => setShiftManager(false)}>Close</button>}>
        <div className="callout">Create named shifts such as Morning, Evening or Night, with optional separate usernames for identification.</div>
        <label>Shift name<input value={shiftName} onChange={(event) => setShiftName(event.target.value)} placeholder="e.g. Morning Shift" /></label>
        <label>Shift username (optional)<input value={shiftUsername} onChange={(event) => setShiftUsername(event.target.value)} placeholder="e.g. morning" /></label>
        <button className="btn primary" disabled={!shiftName.trim()} onClick={saveShift}>Create shift</button>
        {payrollError && <div className="callout warn" role="alert">{payrollError}</div>}
        <h3 style={{ marginTop: 18 }}>Configured shifts</h3>
        {shiftProfiles.length ? <div>{shiftProfiles.map((profile) => <div className="line" key={profile.id}><span><b>{profile.name}</b>{profile.username ? ` · ${profile.username}` : ""}</span><span className="badge live">Active</span></div>)}</div>
          : <p className="muted">No named shifts configured yet.</p>}
      </Modal>}
      {salaryEditor && <Modal title={`Monthly salary · ${salaryEditor.name}`} onClose={() => setSalaryEditor(null)}
        foot={<><button className="btn" onClick={() => setSalaryEditor(null)}>Cancel</button><button className="btn primary" disabled={!salaryAmount || !Number.isFinite(Number(salaryAmount)) || Number(salaryAmount) <= 0 || !validPayrollMonth(effectiveMonth)} onClick={saveSalary}>Save salary</button></>}>
        <p>Changes apply from the selected month; earlier salary periods keep their existing rate.</p>
        <label>Monthly salary (Rs)<input type="number" min="0.01" step="0.01" value={salaryAmount} onChange={(event) => setSalaryAmount(event.target.value)} /></label>
        <label>Effective month<input type="month" value={effectiveMonth} onChange={(event) => setEffectiveMonth(event.target.value)} /></label>
        {payrollError && <div className="callout warn" role="alert">{payrollError}</div>}
      </Modal>}
      {payrollAction && activePayrollSummary && <Modal title={`${payrollAction.type === "advance" ? "Salary advance" : "Pay salary"} · ${payrollAction.employee.name}`}
        onClose={() => setPayrollAction(null)}
        foot={<><button className="btn" onClick={() => setPayrollAction(null)}>Cancel</button><button className="btn primary" disabled={!validPayment} onClick={savePayrollPayment}>{payrollAction.type === "advance" ? "Record advance" : "Record salary payment"}</button></>}>
        <p>Payroll period: <b>{month}</b></p>
        <div className="receipt">
          <div><span>Monthly salary</span><b>{money(activePayrollSummary.monthlySalary)}</b></div>
          <div><span>Advances already received</span><b>{money(activePayrollSummary.advances)}</b></div>
          <div><span>Salary already paid</span><b>{money(activePayrollSummary.paid)}</b></div>
          <div className="total"><span>Available to {payrollAction.type === "advance" ? "advance" : "pay"}</span><b>{money(activePayrollSummary.remaining)}</b></div>
        </div>
        <label>Amount (Rs)<input type="number" min="0.01" max={activePayrollSummary.remaining} step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>
        <label>Payment method<select value={paymentMethod} onChange={(event) => setPaymentMethod(event.target.value)}>
          {["Cash", "Bank transfer", "Easypaisa", "JazzCash"].map((method) => <option key={method}>{method}</option>)}
        </select></label>
        {paymentMethod !== "Cash" && <label>Transaction reference<input value={paymentReference} onChange={(event) => setPaymentReference(event.target.value)} /></label>}
        <label>Note (optional)<input maxLength={300} value={paymentNote} onChange={(event) => setPaymentNote(event.target.value)} /></label>
        {payrollError && <div className="callout warn" role="alert">{payrollError}</div>}
      </Modal>}
    </>
  );
}
