"use client";
import { useState } from "react";
import { useStore, money, RATES } from "@/lib/store";
import { PageHead } from "@/components/ui";
import Receipt from "@/components/Receipt";

export default function Sell() {
  const { db, sellPackage, say } = useStore();
  const [c, setC] = useState(0), [m, setM] = useState("Cash"), [ref, setRef] = useState(""), [rc, setRc] = useState(null);
  if (!db) return null;
  const sell = async (k) => {
    const cu = db.customers.find((x) => x.id === +c);
    const result = await sellPackage(+c, k, m, ref.trim());
    if (!result) return say("Unable to sell package. Check customer and payment details.");
    if (result.queued) return say("Package sale queued");
    const sold = result.package || k;
    say(`${sold.n} sold`);
    setRc({ no: result.no, t: Date.now(), name: cu.name, what: sold.n, detail: `Paid ${money(sold.price)} · wallet +${money(result.credit)} · plan ${result.credit} credit`, method: m, ref: ref.trim(), balance: cu.balance + result.credit, by: db.user.name });
  };
  return (
    <>
      <PageHead title="Sell package" sub="The customer pays the package price and the wallet is credited with the full play value." />
      <div className="fg" style={{ maxWidth: 560, marginBottom: 18 }}>
        <label>Customer<select value={c} onChange={(e) => setC(e.target.value)}>{db.customers.map((x) => <option key={x.id} value={x.id}>{x.name} · {money(x.balance)}</option>)}</select></label>
        <label>Payment method<select value={m} onChange={(e) => setM(e.target.value)}>{["Cash", "Online payment gateway", "Easypaisa", "JazzCash", "Bank transfer"].map((x) => <option key={x}>{x}</option>)}</select></label>
        {m !== "Cash" && <label>Transaction/reference ID<input value={ref} onChange={(event) => setRef(event.target.value)} placeholder="Enter confirmed payment reference" /></label>}
      </div>
      <div className="cards3">{(db.packages || []).filter((k) => k.on).map((k) => (
        <div className="pk" key={k.id || k.n}><h3>{k.n}</h3><div className="big">{money(k.price)}</div>
          <small>{k.min / 60 >= 1 ? `${k.min / 60} hour${k.min > 60 ? "s" : ""}` : `${k.min} minutes`} of play · wallet +{money(Math.round((k.min / 60) * RATES.Standard))}</small>
          <small>Valid {k.days} day{k.days > 1 ? "s" : ""}</small>
          <button className="btn primary" style={{ marginTop: 10 }} disabled={m !== "Cash" && !ref.trim()} onClick={() => sell(k)}>Sell to customer</button></div>))}</div>
      {rc && <Receipt r={rc} onClose={() => setRc(null)} />}
    </>
  );
}
