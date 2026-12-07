"use client";
import { useState } from "react";
import { money, useStore } from "@/lib/store";
import { Avatar, Icon, Modal, PageHead } from "@/components/ui";

const EMPTY_EMPLOYEE = { name: "", username: "", password: "" };

export default function Employees() {
  const { db, say, createEmployee, toggleEmployee, setAccountPassword } = useStore();
  const [add, setAdd] = useState(false), [form, setForm] = useState(EMPTY_EMPLOYEE);
  const [resetting, setResetting] = useState(null), [password, setPassword] = useState(""), [confirm, setConfirm] = useState(""), [error, setError] = useState("");
  if (!db) return null;

  const employees = db.employees.filter((employee) => employee.tenantId === db.user.tenantId);
  const activeCount = employees.filter((employee) => employee.on).length;
  const shiftCount = new Set(employees.map((employee) => employee.shift).filter(Boolean)).size;
  const accountFor = (employee) => db.accounts.find((account) => account.employeeId === employee.id);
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

  return (
    <>
      <PageHead title="Employees" sub="Manage cashier accounts, shifts and individual refund approval limits"><button className="btn primary" onClick={() => { setError(""); setAdd(true); }}><Icon n="plus" size={16} />Add employee</button></PageHead>
      <div className="employee-overview">
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-total"><Icon n="users" size={20} /></span><div><small>Team members</small><b>{employees.length}</b><span>Employee accounts</span></div></div>
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-active"><Icon n="shield" size={20} /></span><div><small>Active accounts</small><b>{activeCount}</b><span>Ready for their shift</span></div></div>
        <div className="employee-overview-card"><span className="employee-overview-icon employee-icon-shifts"><Icon n="clock" size={20} /></span><div><small>Shifts covered</small><b>{shiftCount}</b><span>Assigned shift schedules</span></div></div>
      </div>
      <section className="panel employee-directory">
        <div className="employee-directory-head"><div><h2>Employee directory</h2><p>Review account access, shift assignments and refund permissions.</p></div><span className="employee-count"><Icon n="users" size={15} />{employees.length} {employees.length === 1 ? "employee" : "employees"}</span></div>
        {error && !add && !resetting && <div className="employee-alert" role="alert"><Icon n="alert" size={16} />{error}</div>}
        <table className="employee-table">
          <thead><tr><th>Employee</th><th>Username</th><th>Role</th><th>Shift</th><th className="r">Refund limit</th><th>Account</th><th className="r">Actions</th></tr></thead>
          <tbody>{employees.length ? employees.map((employee) => (
            <tr key={employee.id}>
              <td><div className="cell employee-profile"><Avatar name={employee.name} /><span><b>{employee.name}</b><small>Cashier account</small></span></div></td>
              <td><span className="employee-username">{accountFor(employee)?.username || "—"}</span></td>
              <td><span className="employee-role">{employee.role}</span></td>
              <td><span className="employee-shift"><Icon n="clock" size={15} />{employee.shift || "Not assigned"}</span></td>
              <td className="r"><b className="employee-limit">{money(employee.limit)}</b></td>
              <td><div className="employee-access"><span className={"badge " + (employee.on ? "live" : "low")}>{employee.on ? "Active" : "Suspended"}</span><button className={"switch" + (employee.on ? " on" : "")} onClick={async () => { if (!await toggleEmployee(employee.id)) setError("Unable to update employee account."); else setError(""); }} aria-label={employee.on ? `Suspend ${employee.name}` : `Activate ${employee.name}`} aria-pressed={employee.on} /></div></td>
              <td className="r"><button className="btn sm employee-password-button" onClick={() => { setResetting(employee); setError(""); }}><Icon n="key" size={15} />Change password</button></td>
            </tr>
          )) : <tr><td colSpan="7"><div className="employee-empty"><span className="employee-empty-icon"><Icon n="users" size={21} /></span><b>No employees yet</b><span>Add an employee account to manage shift access and refund limits.</span><button type="button" className="btn sm primary" onClick={() => { setError(""); setAdd(true); }}><Icon n="plus" size={15} />Add employee</button></div></td></tr>}</tbody>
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
    </>
  );
}
