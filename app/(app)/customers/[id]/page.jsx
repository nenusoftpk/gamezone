"use client";
import { useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useStore, money, dateStr, timeStr, isActiveMember, DAY, MEMBERSHIP_DAYS } from "@/lib/store";
import { Avatar, Modal, Icon } from "@/components/ui";
import TopUp from "@/components/TopUp";

export default function Customer() {
  const { id } = useParams(), { db, requestRefund, renewMembership, say } = useStore();
  const [top, setTop] = useState(false), [rf, setRf] = useState(false), [membershipConfirm, setMembershipConfirm] = useState(false), [amt, setAmt] = useState(""), [why, setWhy] = useState("");
  if (!db) return null;
  const c = db.customers.find((x) => x.id === +id);
  if (!c) return <><Link className="back" href="/customers">← Customers</Link><div className="panel pad">This customer was not found. Go back to the list and pick another.</div></>;
  const member = isActiveMember(c), admin = db.user.role === "admin";
  const confirmMembership = async () => {
    if (await renewMembership(c.id)) {
      setMembershipConfirm(false);
      say(member ? "Membership renewed for 30 days" : "Membership activated for 30 days");
    } else say("Unable to update membership");
  };
  const renewalExpiry = Math.max(Date.now(), Number.isFinite(c.membershipExpiresAt) ? c.membershipExpiresAt : Date.now()) + MEMBERSHIP_DAYS * DAY;
  const led = db.ledger.filter((l) => l.customerId === c.id), ses = db.sessions.filter((s) => s.customerId === c.id);
  const topped = led.filter((l) => l.type === "topup" || l.type === "package").reduce((a, l) => a + l.amount, 0), spent = ses.reduce((a, s) => a + s.amount, 0);
  const kind = { topup: ["Top-up", "live"], package: ["Package", "live"], refund: ["Refund", "low"], debit: ["Session", "paused"], session_payment: ["Session checkout", "live"], credit_payment: ["Loan repayment", "live"], cafe_order: ["Cafe order", "live"] };
  return (
    <>
      <Link className="back" href="/customers">← Customers</Link>
      <header className="page-head"><div className="hdr"><Avatar name={c.name} /><div><h1>{c.name}</h1><p style={{ margin: 0, color: "var(--mu)" }}>{c.phone} · {member ? `Member until ${dateStr(c.membershipExpiresAt)}` : c.membershipExpiresAt ? "Membership expired" : "Regular customer"}</p></div></div>
        <div className="head-actions"><button className="btn" onClick={() => setRf(true)}>Request refund</button>{admin && <button className="btn" onClick={() => setMembershipConfirm(true)}><Icon n="users" size={16} />{member ? "Renew membership" : "Activate membership"}</button>}{member && <button className="btn primary" onClick={() => setTop(true)}><Icon n="plus" size={16} />Top-up</button>}</div></header>
      <div className="kpis">
        <div className="kpi"><span>Wallet balance</span><b>{money(c.balance)}</b><small>Available now</small></div>
        <div className="kpi"><span>Total added</span><b>{money(topped)}</b><small>Top-ups and packages</small></div>
        <div className="kpi"><span>Total played</span><b>{money(spent)}</b><small>Across all sessions</small></div>
        <div className="kpi"><span>Sessions</span><b>{ses.length}</b><small>{ses.reduce((a, s) => a + s.minutes, 0)} minutes</small></div>
      </div>
      {c.username && c.password && <div className="panel pad">
        <h3>Customer login details</h3>
        <div className="line"><span>Username</span><b>{c.username}</b></div>
        <div className="line"><span>Password</span><b>{c.password}</b></div>
      </div>}
      <div className="panel"><table>
        <thead><tr><th>Date</th><th>Type</th><th>Details</th><th className="r">Amount</th></tr></thead>
        <tbody>{led.map((l) => <tr key={l.id}><td>{dateStr(l.t)} · {timeStr(l.t)}</td><td><span className={"badge " + kind[l.type][1]}>{kind[l.type][0]}</span></td>
          <td>{l.type === "debit" ? `Played on ${l.method}` : `${l.method}${l.ref ? " · " + l.ref : ""}${l.no ? " · " + l.no : ""}`}</td>
          <td className={"r " + (l.amount < 0 ? "neg" : "pos")}><b>{l.amount < 0 ? "−" : "+"}{money(Math.abs(l.amount))}</b></td></tr>)}
          {!led.length && <tr><td colSpan="4" className="empty">No wallet activity yet. Add a top-up to get started.</td></tr>}</tbody>
      </table></div>
      {top && <TopUp initial={c.id} onClose={() => setTop(false)} />}
      {membershipConfirm && <Modal title={member ? "Renew membership?" : "Activate membership?"} onClose={() => setMembershipConfirm(false)}
        foot={<><button className="btn" onClick={() => setMembershipConfirm(false)}>Cancel</button><button className="btn primary" onClick={confirmMembership}>{member ? "Confirm renewal" : "Confirm activation"}</button></>}>
        <p>Confirm the membership change for <b>{c.name}</b>.</p>
        <div className="receipt">
          <div><span>Membership period</span><b>{MEMBERSHIP_DAYS} days</b></div>
          <div><span>Valid until</span><b>{dateStr(renewalExpiry)}</b></div>
          <div><span>Member benefit</span><b>10% off station rates</b></div>
          <div><span>Membership fee</span><b>None</b></div>
        </div>
        <div className="callout">Active members can top up their wallet. Renewing an active membership extends it from its current expiry date.</div>
      </Modal>}
      {rf && <Modal title="Request refund" onClose={() => setRf(false)} foot={<><button className="btn" onClick={() => setRf(false)}>Cancel</button><button className="btn primary" disabled={!(+amt > 0 && +amt <= c.balance) || !why.trim()} onClick={async () => { const result = await requestRefund(c.id, +amt, why.trim()); if (!result) return say("Unable to submit refund request"); setRf(false); setAmt(""); setWhy(""); say("Refund sent to admin for approval"); }}>Send for approval</button></>}>
        <label>Amount (Rs, up to {money(c.balance)})<input type="number" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
        <label>Reason<input value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why is this refund needed?" /></label>
      </Modal>}
    </>
  );
}
