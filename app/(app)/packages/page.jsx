"use client";
import { useState } from "react";
import { money, useStore } from "@/lib/store";
import { Modal, PageHead } from "@/components/ui";

const EMPTY_FORM = { name: "", minutes: "", price: "", days: "1" };

export default function Packages() {
  const { db, createPackage, updatePackage, togglePackage, deletePackage, say } = useStore();
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  if (!db) return null;

  const admin = db.user?.role === "admin";
  const packages = db.packages || [];
  const openNew = () => { setForm(EMPTY_FORM); setEditing({ isNew: true }); };
  const openEdit = (pack) => {
    setForm({ name: pack.n, minutes: String(pack.min), price: String(pack.price), days: String(pack.days) });
    setEditing(pack);
  };
  const closeEditor = () => { if (!busy) setEditing(null); };
  const save = async () => {
    if (busy) return;
    setBusy(true);
    const saved = editing.isNew
      ? await createPackage({ name: form.name.trim(), minutes: Number(form.minutes), price: Number(form.price), days: Number(form.days) })
      : await updatePackage(editing.id, { name: form.name.trim(), minutes: Number(form.minutes), price: Number(form.price), days: Number(form.days) });
    setBusy(false);
    if (!saved) return say("Unable to save package. Check the details and package name.");
    setEditing(null);
    say(editing.isNew ? "Package created" : "Package updated");
  };
  const toggle = async (pack) => {
    if (!await togglePackage(pack.id)) return say("Unable to update package status.");
    say(pack.on ? "Package deactivated" : "Package activated");
  };
  const remove = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    const removed = await deletePackage(deleting.id);
    setBusy(false);
    if (!removed) return say("Unable to delete package.");
    say("Package deleted");
    setDeleting(null);
  };
  const validForm = form.name.trim() && Number.isInteger(Number(form.minutes)) && Number(form.minutes) >= 1
    && Number(form.minutes) <= 10080
    && Number.isFinite(Number(form.price)) && Number(form.price) > 0
    && Number.isInteger(Number(form.days)) && Number(form.days) >= 1 && Number(form.days) <= 3650;

  return (
    <>
      <PageHead title="Packages" sub="Prepaid play time bundles. Changes apply to new purchases only.">
        {admin && <button className="btn primary" onClick={openNew}>New package</button>}
      </PageHead>
      <div className="cards3">{packages.map((pack) => (
        <div className="pk" key={pack.id || pack.n} style={{ opacity: pack.on ? 1 : .6 }}>
          <div className="line" style={{ border: 0, padding: 0 }}>
            <h3>{pack.n}</h3>
            {admin && <button className={"switch" + (pack.on ? " on" : "")} onClick={() => toggle(pack)} aria-label={`Toggle ${pack.n}`} />}
          </div>
          <div className="big">{money(pack.price)}</div>
          <small>{pack.min / 60 >= 1 ? `${pack.min / 60} hour${pack.min > 60 ? "s" : ""}` : `${pack.min} minutes`} of play · {money((pack.price / pack.min) * 60)}/hr</small>
          <small>Valid for {pack.days} day{pack.days > 1 ? "s" : ""} after purchase</small>
          {admin && <div className="line">
            <button className="btn" onClick={() => openEdit(pack)}>Edit</button>
            <button className="btn danger" onClick={() => setDeleting(pack)}>Delete</button>
          </div>}
        </div>))}
        {!packages.length && <p className="empty">No packages have been added.</p>}
      </div>
      {editing && <Modal title={editing.isNew ? "New package" : `Edit package · ${editing.n}`} onClose={closeEditor} foot={<>
        <button className="btn" disabled={busy} onClick={closeEditor}>Cancel</button>
        <button className="btn primary" disabled={busy || !validForm} onClick={save}>{busy ? "Saving…" : "Save package"}</button>
      </>}>
        <label>Package name<input maxLength="80" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>Play time (minutes)<input type="number" min="1" max="10080" step="1" value={form.minutes} onChange={(event) => setForm({ ...form, minutes: event.target.value })} /></label>
        <label>Price (Rs)<input type="number" min="1" step="1" value={form.price} onChange={(event) => setForm({ ...form, price: event.target.value })} /></label>
        <label>Validity (days)<input type="number" min="1" max="3650" step="1" value={form.days} onChange={(event) => setForm({ ...form, days: event.target.value })} /></label>
      </Modal>}
      {deleting && <Modal title={`Delete ${deleting.n}?`} onClose={() => !busy && setDeleting(null)} foot={<>
        <button className="btn" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
        <button className="btn danger" disabled={busy} onClick={remove}>{busy ? "Deleting…" : "Delete package"}</button>
      </>}>
        <p>Customers will no longer be able to buy this package. Previous sales remain in the ledger.</p>
      </Modal>}
    </>
  );
}
