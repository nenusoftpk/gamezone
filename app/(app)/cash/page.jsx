"use client";
import { useStore, money, timeStr, dateStr } from "@/lib/store";
import { Icon, PageHead } from "@/components/ui";

const COLLECTION_TYPES = ["topup", "package", "session_payment", "credit_payment", "cafe_order"];
const labelFor = (type) => ({
  session_payment: "Session checkout",
  credit_payment: "Loan repayment",
  cafe_order: "Cafe order",
  package: "Package",
  topup: "Wallet top-up",
}[type] || "Collection");

export default function Cash() {
  const { db } = useStore();
  if (!db) return null;

  const mine = db.user.role === "employee";
  const entries = db.ledger
    .filter((entry) => COLLECTION_TYPES.includes(entry.type) && (!mine || entry.by === db.user.name))
    .sort((a, b) => b.t - a.t);
  const amountOf = (entry) => Number(entry.type === "package" ? entry.paid ?? entry.amount ?? 0 : entry.amount ?? 0);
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

  return (
    <>
      <PageHead
        title="Cash collection"
        sub={mine ? "Your recorded collections and recent payment activity" : "Branch collection totals and recent payment activity"}
      />

      <section className="cash-overview" aria-label="Collection summary">
        <div className="cash-stat-card cash-stat-total">
          <span className="cash-stat-icon"><Icon n="chart" size={19} /></span>
          <div><small>Total collected</small><b>{money(totalCollected)}</b><span>{entries.length} collection{entries.length === 1 ? "" : "s"}</span></div>
        </div>
        <div className="cash-stat-card cash-stat-notes">
          <span className="cash-stat-icon"><Icon n="wallet" size={19} /></span>
          <div><small>Cash received</small><b>{money(cash)}</b><span>Cash payments</span></div>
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
    </>
  );
}
