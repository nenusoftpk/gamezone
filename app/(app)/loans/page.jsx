"use client";
import { useState } from "react";
import { useStore, money, dateStr } from "@/lib/store";
import { Modal, PageHead } from "@/components/ui";

const METHODS = ["Cash", "Easypaisa", "JazzCash", "Bank transfer"];

export default function Loans() {
  const { db, repayCustomerCredit, say } = useStore();
  const [repayId, setRepayId] = useState(null);
  const [repayAmount, setRepayAmount] = useState(""), [method, setMethod] = useState(METHODS[0]), [repayRef, setRepayRef] = useState("");
  const [saving, setSaving] = useState(false);
  if (!db) return null;

  const totalLoaned = db.customerCredits.reduce((sum, credit) => sum + credit.amount, 0);
  const totalPaid = db.customerCredits.reduce((sum, credit) => sum + credit.paid, 0);
  const outstanding = totalLoaned - totalPaid;
  const activeCredit = db.customerCredits.find((credit) => credit.id === repayId);
  const customerName = (id) => db.customers.find((customer) => customer.id === id)?.name || "Unknown customer";
  const activeDue = activeCredit ? activeCredit.amount - activeCredit.paid : 0;
  const paymentAmount = Number(repayAmount);
  const validRepayment = Number.isFinite(paymentAmount) && paymentAmount > 0 && paymentAmount <= activeDue;
  const paidProgress = activeCredit?.amount > 0 ? Math.min(100, Math.max(0, activeCredit.paid / activeCredit.amount * 100)) : 0;
  const savePayment = async () => {
    if (!activeCredit || !validRepayment || (method !== "Cash" && !repayRef.trim()) || saving) return;
    setSaving(true);
    try {
      if (await repayCustomerCredit(activeCredit.id, paymentAmount, method, repayRef.trim())) {
        setRepayId(null);
        setRepayRef("");
        say("Customer payment recorded");
      } else {
        say("Unable to record customer payment");
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHead title="Customer loans" sub="Loans are created only by converting unpaid session bills at checkout." />
      <div className="callout" style={{ margin: "0 0 18px" }}>To create a loan, open a session bill in checkout and choose “Convert to customer loan”. Record repayments here.</div>
      <div className="kpis">
        <div className="kpi"><span>Total loans</span><b>{money(totalLoaned)}</b><small>Customer credit recorded</small></div>
        <div className="kpi"><span>Repaid</span><b>{money(totalPaid)}</b><small>Payments received against loans</small></div>
        <div className="kpi"><span>Outstanding</span><b>{money(outstanding)}</b><small>Still owed by customers</small></div>
      </div>
      <div className="panel"><table>
        <thead><tr><th>Date</th><th>Customer</th><th>Charge</th><th className="r">Amount</th><th className="r">Paid</th><th className="r">Due</th><th>Status</th><th /></tr></thead>
        <tbody>{db.customerCredits.map((credit) => {
          const due = credit.amount - credit.paid;
          return <tr key={credit.id}>
            <td>{dateStr(credit.t)}</td><td><b>{customerName(credit.customerId)}</b></td><td>{credit.description}
              {credit.payments.length > 0 && <details><summary>Payments ({credit.payments.length})</summary>{credit.payments.map((payment, index) => <div className="line" key={index}><span>{dateStr(payment.t)} · {payment.method}{payment.ref ? ` · ${payment.ref}` : ""} · {payment.by}</span><b>{money(payment.amount)}</b></div>)}</details>}
            </td>
            <td className="r">{money(credit.amount)}</td><td className="r">{money(credit.paid)}</td><td className="r"><b>{money(due)}</b></td>
            <td><span className={"badge " + (due === 0 ? "live" : "paused")}>{due === 0 ? "Paid" : "Outstanding"}</span></td>
            <td className="r">{due > 0 && <button className="btn sm" onClick={() => { setRepayId(credit.id); setRepayAmount(String(due)); setMethod(METHODS[0]); setRepayRef(""); }}>Record payment</button>}</td>
          </tr>;
        })}
          {!db.customerCredits.length && <tr><td colSpan="8" className="empty">No customer loans recorded yet.</td></tr>}
        </tbody>
      </table></div>

      {activeCredit && <Modal title="Record customer payment" onClose={() => !saving && setRepayId(null)} foot={<>
        <button className="btn" disabled={saving} onClick={() => setRepayId(null)}>Cancel</button>
        <button className="btn primary" disabled={!validRepayment || (method !== "Cash" && !repayRef.trim()) || saving} onClick={savePayment}>{saving ? "Saving payment…" : "Save payment"}</button>
      </>}>
        <div className="loan-payment">
          <section className="loan-payment-summary" aria-label="Loan summary">
            <div className="loan-payment-customer">
              <span className="loan-payment-avatar" aria-hidden="true">{customerName(activeCredit.customerId).split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span>
              <div><span className="loan-payment-eyebrow">Payment for</span><strong>{customerName(activeCredit.customerId)}</strong><small>{activeCredit.description} · {dateStr(activeCredit.t)}</small></div>
            </div>
            <div className="loan-payment-balances">
              <div><span>Loan amount</span><b>{money(activeCredit.amount)}</b></div>
              <div><span>Already paid</span><b>{money(activeCredit.paid)}</b></div>
              <div className="loan-payment-due"><span>Outstanding</span><b>{money(activeDue)}</b></div>
            </div>
            <div className="loan-payment-progress" role="progressbar" aria-label="Loan repayment progress" aria-valuenow={Math.round(paidProgress)} aria-valuemin="0" aria-valuemax="100">
              <span style={{ width: `${paidProgress}%` }} />
            </div>
          </section>

          <label className="loan-payment-amount">Payment amount
            <div className="loan-amount-field">
              <span aria-hidden="true">Rs</span>
              <input aria-label="Payment amount in rupees" aria-describedby="loan-payment-amount-help" type="number" min="1" max={activeDue} step="1" value={repayAmount} disabled={saving} onChange={(event) => setRepayAmount(event.target.value)} />
              <button type="button" className="loan-pay-full" disabled={saving} onClick={() => setRepayAmount(String(activeDue))}>Pay full</button>
            </div>
            <small id="loan-payment-amount-help" className={repayAmount && !validRepayment ? "loan-payment-error" : ""}>
              {repayAmount && !validRepayment ? `Enter an amount between Rs 1 and ${money(activeDue)}.` : `Up to ${money(activeDue)} can be paid against this loan.`}
            </small>
          </label>

          <fieldset className="loan-payment-method-field" disabled={saving}>
            <legend>Payment method</legend>
            <div className="loan-payment-methods">
              {METHODS.map((item) => <label className="loan-payment-method" key={item}>
                <input type="radio" name="loan-payment-method" value={item} checked={method === item} onChange={() => { setMethod(item); if (item === "Cash") setRepayRef(""); }} />
                <span><strong>{item}</strong><small>{{ Cash: "Received in person", Easypaisa: "Mobile wallet", JazzCash: "Mobile wallet", "Bank transfer": "Bank transfer" }[item]}</small></span>
              </label>)}
            </div>
          </fieldset>

          {method !== "Cash" && <label className="loan-payment-reference">Transaction reference <span>Required</span>
            <input required value={repayRef} disabled={saving} onChange={(event) => setRepayRef(event.target.value)} placeholder="Enter receipt or transaction ID" />
            <small>Use the reference shown on the payment receipt.</small>
          </label>}

          {validRepayment && <div className="loan-payment-after"><span>Remaining after this payment</span><strong>{money(Math.max(0, activeDue - paymentAmount))}</strong></div>}
        </div>
      </Modal>}
    </>
  );
}
