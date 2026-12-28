"use client";
import { useState } from "react";
import { useStore, money, isActiveMember } from "@/lib/store";
import { Modal } from "@/components/ui";
import Receipt from "@/components/Receipt";

export default function TopUp({ initial, onClose }) {
  const { db, topUp, say } = useStore();
  const [c, setC] = useState(initial), [amt, setAmt] = useState(1000), [m, setM] = useState("Cash"), [ref, setRef] = useState(""), [rc, setRc] = useState(null), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  if (rc) return <Receipt r={rc} onClose={onClose} />;
  const members = db.customers.filter((customer) => isActiveMember(customer));
  const customer = members.find((entry) => entry.id === +c) || members[0];
  const digital = m !== "Cash", bad = !customer || !(amt > 0) || (digital && !ref.trim());
  const go = async () => {
    if (!customer) return;
    setBusy(true);
    try {
      const result = await topUp(customer.id, +amt, m, ref.trim());
      if (!result) {
        setError("Only active members can top up. Check the customer's membership and try again.");
        return;
      }
      if (result.queued) {
        onClose();
        say("Wallet top-up queued");
        return;
      }
      say(`${money(amt)} added to wallet`);
      setRc({ no: result.no, t: Date.now(), name: customer.name, what: "Top-up", detail: money(amt), method: m, ref: ref.trim(), balance: customer.balance + +amt, by: db.user.name });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Wallet top-up" onClose={onClose}
      foot={<><button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={bad || busy} onClick={go}>{busy ? "Saving…" : "Add to wallet"}</button></>}>
      {members.length ? <>
        <label>Active member<select value={customer.id} onChange={(e) => { setC(e.target.value); setError(""); }}>{members.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {money(entry.balance)}</option>)}</select></label>
        <label>Amount (Rs)<input type="number" min="1" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
        <div className="chips">{[500, 1000, 2000, 5000].map((a) => <button key={a} className={"chip" + (+amt === a ? " on" : "")} onClick={() => setAmt(a)}>{money(a)}</button>)}</div>
        <label>Payment method<select value={m} onChange={(e) => setM(e.target.value)}>{["Cash", "Online payment gateway", "Easypaisa", "JazzCash", "Bank transfer"].map((x) => <option key={x}>{x}</option>)}</select></label>
        {digital && <label>Transaction reference<input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="e.g. EP-120045" /></label>}
      </> : <div className="callout warn">Only customers with an active membership can top up. Activate or renew a membership first.</div>}
      {error && <div className="callout warn" role="alert">{error}</div>}
    </Modal>
  );
}
