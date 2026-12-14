"use client";
import { useState } from "react";
import { useStore, money, timeStr, dateStr } from "@/lib/store";
import { Icon, Modal, PageHead } from "@/components/ui";
import { COLLECTION_TYPES, cashCollectionAmount, getUnhandedCashEntries } from "@/lib/cash-handover";

const labelFor = (type) => ({
  session_payment: "Session checkout",
  credit_payment: "Loan repayment",
  cafe_order: "Cafe order",
  package: "Package",
  topup: "Wallet top-up",
}[type] || "Collection");

export default function Cash() {
  const { db, handoverCash, say } = useStore();
  const [handoverOpen, setHandoverOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  if (!db) return null;

  const mine = db.user.role === "employee";
  const entries = db.ledger
    .filter((entry) => COLLECTION_TYPES.includes(entry.type) && (!mine || entry.by === db.user.name))
    .sort((a, b) => b.t - a.t);
  const amountOf = cashCollectionAmount;
  const byMethod = entries.reduce((totals, entry) => {
    const method = entry.method || "Other";
    totals[method] = (totals[method] || 0) + amountOf(entry);
    return totals;
  }, {});
  const paymentMethods = Object.entries(byMethod).sort((a, b) => b[1] - a[1]);
  const cash = byMethod.Cash || 0;
  const digital = paymentMethods.filter(([method]) => method !== "Cash").reduce((sum, [, amount]) => sum + amount, 0);
  const totalCollected = cash + digital;
  const methodMax = Math.max(1, ...paymentMethods.map(([, amount]) => amount));
  const handovers = (db.cashHandovers || []).filter((entry) => !mine || entry.by === db.user.name)
    .sort((a, b) => b.t - a.t);
  const pendingCashEntries = getUnhandedCashEntries(db.ledger, db.cashHandovers, db.user);
  const cashToHandover = pendingCashEntries.reduce((sum, entry) => sum + amountOf(entry), 0);
  const completedHandovers = handovers.filter((handover) => handover.role === (mine ? "employee" : "admin"));
  const cashHandedOver = completedHandovers.reduce((sum, handover) => sum + Number(handover.amount || 0), 0);

  const submitHandover = async () => {
    if (submitting || cashToHandover <= 0) return;
    setSubmitting(true);
    try {
      const result = await handoverCash(pendingCashEntries.map((entry) => String(entry.id)));
      if (!result) {
        say("Cash handover could not be saved. Please try again.");
        return;
      }
      setHandoverOpen(false);
      if (result.queued) {
        say("Cash handover queued");
        return;
      }
      say(`${money(result.amount)} cash handed over successfully`);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <PageHead
        title="Cash collection"
        sub={mine ? "Your recorded collections and recent payment activity" : "Branch collection totals and recent payment activity"}
      >
        <button type="button" className="btn primary cash-handover-button" disabled={cashToHandover <= 0} onClick={() => setHandoverOpen(true)}>
          <Icon n="wallet" size={16} />{mine ? "Hand over to admin" : "Record handover"}
        </button>
      </PageHead>

      <section className="cash-overview" aria-label="Collection summary">
        <div className="cash-stat-card cash-stat-total">
          <span className="cash-stat-icon"><Icon n="wallet" size={19} /></span>
          <div><small>Cash ready for handover</small><b>{money(cashToHandover)}</b><span>{pendingCashEntries.length} cash payment{pendingCashEntries.length === 1 ? "" : "s"} pending</span></div>
        </div>
        <div className="cash-stat-card cash-stat-notes">
          <span className="cash-stat-icon"><Icon n="shield" size={19} /></span>
          <div><small>{mine ? "Cash handed over" : "Cash transferred to safe"}</small><b>{money(cashHandedOver)}</b><span>{completedHandovers.length} recorded transfer{completedHandovers.length === 1 ? "" : "s"}</span></div>
        </div>
        <div className="cash-stat-card cash-stat-digital">
          <span className="cash-stat-icon"><Icon n="mobile" size={19} /></span>
          <div><small>Digital received</small><b>{money(digital)}</b><span>Non-cash payments</span></div>
        </div>
      </section>

      <section className="panel cash-method-panel cash-method-full">
        <div className="cash-panel-heading">
          <span className="cash-heading-icon cash-heading-purple"><Icon n="chart" size={20} /></span>
          <div><h2>Payment breakdown</h2><p>Collections by payment method</p></div>
        </div>
        {paymentMethods.length ? <div className="cash-method-list">{paymentMethods.map(([method, amount]) => <div className="cash-method-row" key={method}>
          <div className="cash-method-label"><span>{method}</span><b>{money(amount)}</b></div>
          <div className="cash-method-track"><i style={{ width: `${amount / methodMax * 100}%` }} /></div>
          <small>{totalCollected ? `${Math.round(amount / totalCollected * 100)}% of collections` : "0% of collections"}</small>
        </div>)}</div> : <div className="cash-empty"><span><Icon n="wallet" size={20} /></span><b>No collections yet</b><small>Payment totals will appear here as transactions are recorded.</small></div>}
        <div className="cash-method-total"><span>Total received</span><b>{money(totalCollected)}</b></div>
      </section>

      <section className="panel cash-activity-panel">
        <div className="cash-section-heading">
          <div><h2>Collection activity</h2><p>Recent payments recorded for {mine ? "your account" : "the branch"}.</p></div>
          <span className="cash-entry-count"><Icon n="file" size={15} />{entries.length} {entries.length === 1 ? "entry" : "entries"}</span>
        </div>
        <div className="cash-activity-list">
          {entries.slice(0, 30).map((entry) => {
            const customer = db.customers.find((item) => String(item.id) === String(entry.customerId));
            const customerName = customer?.name || (entry.type === "cafe_order" ? "Walk-in customer" : "Customer");
            return <article className="cash-activity-row" key={entry.id}>
              <span className={`cash-activity-icon${entry.method === "Cash" ? " cash" : " digital"}`}><Icon n={entry.method === "Cash" ? "wallet" : "mobile"} size={17} /></span>
              <div className="cash-activity-main"><b>{customerName}</b><span>{labelFor(entry.type)}{entry.no ? ` · ${entry.no}` : ""}</span></div>
              <span className="cash-activity-method">{entry.method || "Other"}</span>
              <div className="cash-activity-time"><b>{dateStr(entry.t)}</b><span>{timeStr(entry.t)} · {entry.by || "—"}</span></div>
              <strong className="cash-activity-amount">+{money(amountOf(entry))}</strong>
            </article>;
          })}
          {!entries.length && <div className="cash-empty"><span><Icon n="file" size={20} /></span><b>No collection activity</b><small>Completed payments will appear here.</small></div>}
        </div>
        {entries.length > 30 && <p className="cash-activity-foot">Showing the 30 most recent collections.</p>}
      </section>

      <section className="panel cash-handover-panel">
        <div className="cash-section-heading">
          <div><h2>Cash handover history</h2><p>{mine ? "Your completed handovers to the admin" : "Cash handed over by employees and recorded by admins"}</p></div>
          <span className="cash-entry-count"><Icon n="shield" size={15} />{handovers.length} handover{handovers.length === 1 ? "" : "s"}</span>
        </div>
        {handovers.length ? <div className="cash-handover-list">{handovers.slice(0, 30).map((handover) => <article className="cash-handover-row" key={handover.id}>
          <span className="cash-handover-icon"><Icon n="wallet" size={17} /></span>
          <div className="cash-handover-person"><b>{handover.by}</b><span>{handover.role === "admin" ? "Branch cash transfer" : "Cashier handover"}</span></div>
          <div className="cash-handover-recipient"><small>Handed to</small><b>{handover.recipient || (handover.role === "admin" ? "Branch safe" : "Branch admin")}</b></div>
          <div className="cash-handover-time"><b>{dateStr(handover.t)}</b><span>{timeStr(handover.t)}</span></div>
          <strong>{money(handover.amount)}</strong>
        </article>)}</div> : <div className="cash-empty"><span><Icon n="shield" size={20} /></span><b>No handovers recorded</b><small>Confirmed cash handovers will appear here.</small></div>}
        {handovers.length > 30 && <p className="cash-activity-foot">Showing the 30 most recent handovers.</p>}
      </section>

      {handoverOpen && <Modal
        title={mine ? "Confirm cash handover" : "Record branch cash handover"}
        onClose={() => { if (!submitting) setHandoverOpen(false); }}
        foot={<>
          <button type="button" className="btn" disabled={submitting} onClick={() => setHandoverOpen(false)}>Cancel</button>
          <button type="button" className="btn primary" disabled={submitting || cashToHandover <= 0} onClick={submitHandover}>
            {submitting ? "Saving…" : mine ? "Confirm handover" : "Record handover"}
          </button>
        </>}
      >
        <div className="cash-handover-confirm">
          <span className="cash-handover-confirm-icon"><Icon n="wallet" size={21} /></span>
          <small>{mine ? "Amount to hand over to the branch admin" : "Branch cash ready to transfer to the safe"}</small>
          <strong>{money(cashToHandover)}</strong>
          <p>This amount will be recorded in the handover history. Any new cash payments remain available for the next handover.</p>
        </div>
      </Modal>}
    </>
  );
}
