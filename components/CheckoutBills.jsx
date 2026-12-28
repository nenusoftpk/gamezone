"use client";

import { useState } from "react";
import { useStore, money, dateStr, timeStr } from "@/lib/store";
import { Icon, Modal, PageHead } from "@/components/ui";
import Receipt from "@/components/Receipt";

export default function CheckoutBills() {
  const { db, checkoutSession, say } = useStore();
  const [checkoutId, setCheckoutId] = useState(null);
  const [method, setMethod] = useState("Cash");
  const [reference, setReference] = useState("");
  const [walletAmount, setWalletAmount] = useState("0");
  const [paymentAmount, setPaymentAmount] = useState("0");
  const [receipt, setReceipt] = useState(null);
  if (!db) return null;

  const pendingBills = db.sessions.filter((session) => session.due > 0 && !session.creditId);
  const pendingTotal = pendingBills.reduce((sum, session) => sum + session.due, 0);
  const selectedBill = pendingBills.find((session) => session.id === checkoutId);
  const customer = selectedBill && db.customers.find((entry) => entry.id === selectedBill.customerId);
  const maxWalletAmount = selectedBill && customer ? Math.min(customer.balance, selectedBill.due) : 0;
  const parsedWalletAmount = walletAmount.trim() ? Number(walletAmount) : Number.NaN;
  const walletApplied = Number.isFinite(parsedWalletAmount) ? parsedWalletAmount : 0;
  const remainingAfterWallet = selectedBill ? Math.max(0, selectedBill.due - walletApplied) : 0;
  const parsedPaymentAmount = paymentAmount.trim() ? Number(paymentAmount) : Number.NaN;
  const toCollect = method === "Customer credit" ? remainingAfterWallet : Number.isFinite(parsedPaymentAmount) ? parsedPaymentAmount : 0;
  const remainingDue = selectedBill ? Math.max(0, selectedBill.due - walletApplied - toCollect) : 0;
  const validWalletAmount = Number.isFinite(parsedWalletAmount) && walletApplied >= 0 && walletApplied <= maxWalletAmount;
  const validPaymentAmount = method === "Customer credit" || (Number.isFinite(parsedPaymentAmount) && toCollect >= 0 && toCollect <= remainingAfterWallet);

  const completeCheckout = async () => {
    if (!selectedBill || !validWalletAmount || !validPaymentAmount || walletApplied + toCollect <= 0) return;
    const deferred = toCollect > 0 && method === "Customer credit";
    const result = await checkoutSession(selectedBill.id, method, reference, deferred, walletApplied, toCollect);
    if (!result) {
      say("Unable to complete checkout");
      return;
    }
    setReceipt({
      no: `B-${selectedBill.id}`,
      t: Date.now(),
      name: customer?.name || "Walk-in",
      what: result.queued ? "Pending session checkout" : deferred ? "Customer loan" : "Session checkout",
      detail: `${selectedBill.station} · ${selectedBill.game} · Wallet ${money(result.wallet)} · ${deferred ? `Loan recorded ${money(result.collected)}` : `Collected ${money(result.collected)}`}`,
      method: deferred ? "Customer credit" : toCollect ? method : "Wallet",
      ref: toCollect && !deferred ? reference.trim() : "",
      balance: Math.max(0, (customer?.balance || 0) - result.wallet),
      by: db.user.name,
    });
    setCheckoutId(null);
    say(result.queued ? "Checkout saved on this device" : deferred ? "Customer loan recorded" : result.remainingDue > 0 ? `Partial payment recorded; ${money(result.remainingDue)} remains due` : "Checkout payment recorded");
  };

  return (
    <>
      <PageHead title="Bills to check out" sub="Review unpaid session bills and record customer payments" />
      <div className="checkout-overview">
        <div className="checkout-overview-card">
          <span className="checkout-overview-icon"><Icon n="file" size={20} /></span>
          <div><small>Unpaid bills</small><b>{pendingBills.length}</b><span>Sessions awaiting payment</span></div>
        </div>
        <div className="checkout-overview-card is-due">
          <span className="checkout-overview-icon"><Icon n="wallet" size={20} /></span>
          <div><small>Outstanding amount</small><b>{money(pendingTotal)}</b><span>Total due across all bills</span></div>
        </div>
      </div>

      <section className="checkout-bills-list" aria-label="Unpaid session bills">
        {pendingBills.map((bill) => {
          const billCustomer = db.customers.find((entry) => entry.id === bill.customerId);
          return (
            <article className="checkout-bill-card" key={bill.id}>
              <div className="checkout-bill-main">
                <div className="checkout-bill-icon"><Icon n="board" size={19} /></div>
                <div className="checkout-bill-info">
                  <div className="checkout-bill-title"><h2>{billCustomer?.name || "Walk-in customer"}</h2><span className="checkout-due-badge">Payment due</span></div>
                  <p>{bill.station} <span>·</span> {bill.game}</p>
                  <small>{dateStr(bill.t)} at {timeStr(bill.t)}{bill.minutes ? ` · ${bill.minutes} min` : ""}</small>
                </div>
              </div>
              <div className="checkout-bill-amounts">
                <div><span>Play bill</span><b>{money(bill.amount)}</b></div>
                <div><span>Wallet paid</span><b>{money(bill.paid || 0)}</b></div>
                <div className="checkout-bill-due"><span>Remaining due</span><b>{money(bill.due)}</b></div>
              </div>
              <button className="btn primary checkout-bill-action" onClick={() => {
                setCheckoutId(bill.id);
                setMethod("Cash");
                setReference("");
                const balance = billCustomer ? Math.max(0, Number(billCustomer.balance) || 0) : 0;
                const wallet = Math.min(balance, bill.due);
                setWalletAmount(String(wallet));
                setPaymentAmount(String(bill.due - wallet));
              }}><Icon n="wallet" size={16} />Checkout bill</button>
            </article>
          );
        })}
        {!pendingBills.length && <div className="checkout-empty">
          <span><Icon n="file" size={22} /></span>
          <h2>All caught up</h2>
          <p>There are no unpaid session bills waiting for checkout.</p>
        </div>}
      </section>

      {selectedBill && <Modal title="Checkout bill" onClose={() => setCheckoutId(null)}
        foot={<><button className="btn" onClick={() => setCheckoutId(null)}>Cancel</button><button className="btn primary" disabled={selectedBill.due <= 0 || !validWalletAmount || !validPaymentAmount || walletApplied + toCollect <= 0 || (toCollect > 0 && method !== "Cash" && method !== "Customer credit" && !reference.trim())} onClick={completeCheckout}>
          {method === "Customer credit" ? `Convert ${money(toCollect)} to loan` : toCollect > 0 ? `Collect ${money(toCollect)}` : "Apply wallet"}
        </button></>}>
        <div className="receipt">
          <div><span>Customer</span><b>{customer?.name || "Walk-in"}</b></div>
          <div><span>Station · game</span><b>{selectedBill.station} · {selectedBill.game}</b></div>
          <div><span>Play bill</span><b>{money(selectedBill.amount)}</b></div>
          <div><span>Previously paid</span><b>{money(selectedBill.paid || 0)}</b></div>
          {customer && <label>Apply from wallet (up to {money(maxWalletAmount)})<input type="number" min="0" max={maxWalletAmount} step="any" value={walletAmount} onChange={(event) => setWalletAmount(event.target.value)} /></label>}
          <div><span>Wallet applied now</span><b>{money(validWalletAmount ? walletApplied : 0)}</b></div>
          <div><span>{method === "Customer credit" ? "Add to customer loan" : "Collect now"}</span><b>{money(validPaymentAmount ? toCollect : 0)}</b></div>
          <div className="total"><span>Remaining bill due</span><b>{money(remainingDue)}</b></div>
        </div>
        {remainingAfterWallet > 0 && <>
          <label>Payment method<select value={method} onChange={(event) => setMethod(event.target.value)}>
            {["Cash", "Easypaisa", "JazzCash", "Bank transfer"].map((item) => <option key={item}>{item}</option>)}
            <option value="Customer credit">Convert to customer loan</option>
          </select></label>
          {method !== "Customer credit" && <>
            <label>Amount received now<input type="number" min="0" max={remainingAfterWallet} step="any" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} /></label>
            {toCollect > 0 && method !== "Cash" && <label>Transaction reference<input value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Enter transaction reference" /></label>}
          </>}
          {method === "Customer credit" && <div className="callout warn">The remaining amount will be added to this customer’s loan balance.</div>}
        </>}
      </Modal>}
      {receipt && <Receipt r={receipt} onClose={() => setReceipt(null)} />}
    </>
  );
}
