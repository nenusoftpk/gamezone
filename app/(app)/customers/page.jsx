"use client";
import { useState } from "react";
import Link from "next/link";
import { useStore, money, dateStr, isActiveMember, DAY, MEMBERSHIP_DAYS, customerCredentials } from "@/lib/store";
import { Avatar, Icon, Modal, PageHead } from "@/components/ui";
import TopUp from "@/components/TopUp";

export default function Customers() {
  const { db, addCustomer, updateCustomer, deleteCustomer, renewMembership, say } = useStore();
  const [q, setQ] = useState(""), [top, setTop] = useState(null), [add, setAdd] = useState(false), [n, setN] = useState(""), [p, setP] = useState("");
  const [editing, setEditing] = useState(null), [editName, setEditName] = useState(""), [editPhone, setEditPhone] = useState("");
  const [deleting, setDeleting] = useState(null), [membershipFor, setMembershipFor] = useState(null);
  const [createdCredentials, setCreatedCredentials] = useState(null);
  if (!db) return null;
  const admin = db.user.role === "admin";
  const rows = db.customers.filter((c) => (c.name + c.phone).toLowerCase().includes(q.toLowerCase()));
  const memberCount = db.customers.filter((customer) => isActiveMember(customer)).length;
  const walletTotal = db.customers.reduce((total, customer) => total + customer.balance, 0);
  const openEdit = (customer) => {
    setEditing(customer);
    setEditName(customer.name);
    setEditPhone(customer.phone === "—" ? "" : customer.phone);
  };
  const saveEdit = async () => {
    if (await updateCustomer(editing.id, editName.trim(), editPhone.trim())) {
      setEditing(null);
      say("Customer updated");
    } else say("Unable to update customer");
  };
  const removeCustomer = async () => {
    if (await deleteCustomer(deleting.id)) {
      setDeleting(null);
      say("Customer and linked records deleted");
    } else say("Unable to delete customer");
  };
  const confirmMembership = async () => {
    const customer = db.customers.find((entry) => entry.id === membershipFor?.id);
    if (!customer) return say("Customer could not be found");
    const active = isActiveMember(customer);
    if (await renewMembership(customer.id)) {
      setMembershipFor(null);
      say(active ? "Membership renewed for 30 days" : "Membership activated for 30 days");
    } else say("Unable to update membership");
  };
  const renewalExpiry = membershipFor
    ? Math.max(Date.now(), Number.isFinite(membershipFor.membershipExpiresAt) ? membershipFor.membershipExpiresAt : Date.now()) + MEMBERSHIP_DAYS * DAY
    : null;
  return (
    <>
      <PageHead title="Customers" sub="Manage customer profiles, memberships and wallet balances">
        <input className="search" placeholder="Search name or phone" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn primary" onClick={() => setAdd(true)}><Icon n="plus" size={16} />New customer</button>
      </PageHead>
      <div className="customer-overview">
        <div className="customer-overview-card"><span className="customer-overview-icon customer-icon-total"><Icon n="users" size={20} /></span><div><small>Total customers</small><b>{db.customers.length}</b><span>Registered profiles</span></div></div>
        <div className="customer-overview-card"><span className="customer-overview-icon customer-icon-members"><Icon n="shield" size={20} /></span><div><small>Active memberships</small><b>{memberCount}</b><span>Eligible for member rates</span></div></div>
        <div className="customer-overview-card"><span className="customer-overview-icon customer-icon-wallet"><Icon n="wallet" size={20} /></span><div><small>Wallet funds</small><b>{money(walletTotal)}</b><span>Across all customers</span></div></div>
      </div>
      <section className="panel customer-directory">
        <div className="customer-directory-head"><div><h2>Customer directory</h2><p>View profiles and manage membership access.</p></div><span className="customer-count"><Icon n="users" size={15} />{db.customers.length} total</span></div>
        <table className="customer-table">
          <thead><tr><th>Customer</th><th>Phone</th><th>Membership</th><th className="r">Wallet balance</th><th className="r">Actions</th></tr></thead>
          <tbody>{rows.map((c) => {
            const member = isActiveMember(c);
            return <tr key={c.id}>
              <td><Link className="cell customer-profile-link" href={`/customers/${c.id}`}><Avatar name={c.name} /><span className="customer-profile-copy"><b>{c.name}</b><small>Customer profile</small></span></Link></td>
              <td><span className="customer-phone">{c.phone}</span></td>
              <td><div className="customer-membership"><span className={"customer-status " + (member ? "is-member" : c.membershipExpiresAt ? "is-expired" : "is-regular")}><Icon n={member ? "shield" : "users"} size={14} />{member ? "Active member" : c.membershipExpiresAt ? "Expired" : "Regular"}</span>
                <small>{member ? `Until ${dateStr(c.membershipExpiresAt)}` : c.membershipExpiresAt ? "Renew to restore member benefits" : "Standard customer rates"}</small></div></td>
              <td className="r"><b className={"customer-balance" + (c.balance < 100 ? " is-low" : "")}>{money(c.balance)}</b></td>
              <td className="r"><div className="customer-actions">
                {member && <button type="button" className="btn sm customer-topup" onClick={() => setTop(c.id)}><Icon n="plus" size={14} />Top up</button>}
                {admin && <>
                  <button type="button" className="btn sm customer-membership-action" title={member ? "Renew membership for 30 days" : "Activate membership for 30 days"} onClick={() => setMembershipFor(c)}><Icon n="users" size={15} /><span>{member ? "Renew membership" : "Activate membership"}</span></button>
                  <div className="customer-icon-actions">
                    <button type="button" className="btn customer-icon-button" title={`Edit ${c.name}`} aria-label={`Edit ${c.name}`} onClick={() => openEdit(c)}><Icon n="edit" size={17} /></button>
                    <button type="button" className="btn danger customer-icon-button" title={`Delete ${c.name}`} aria-label={`Delete ${c.name}`} onClick={() => setDeleting(c)}><Icon n="trash" size={17} /></button>
                  </div>
                </>}
              </div></td>
            </tr>;
          })}{!rows.length && <tr><td colSpan="5"><div className="customer-empty"><span className="customer-overview-icon customer-icon-total"><Icon n="users" size={20} /></span><b>No customers found</b><span>{q ? "Try another name or phone number." : "Add a customer to get started."}</span>{q && <button type="button" className="btn sm" onClick={() => setQ("")}>Clear search</button>}</div></td></tr>}</tbody>
        </table>
      </section>
      {top !== null && <TopUp initial={top} onClose={() => setTop(null)} />}
      {membershipFor && <Modal title={isActiveMember(membershipFor) ? "Renew membership?" : "Activate membership?"} onClose={() => setMembershipFor(null)}
        foot={<><button className="btn" onClick={() => setMembershipFor(null)}>Cancel</button><button className="btn primary" onClick={confirmMembership}>{isActiveMember(membershipFor) ? "Confirm renewal" : "Confirm activation"}</button></>}>
        <p>Confirm the membership change for <b>{membershipFor.name}</b>.</p>
        <div className="receipt">
          <div><span>Membership period</span><b>{MEMBERSHIP_DAYS} days</b></div>
          <div><span>Valid until</span><b>{dateStr(renewalExpiry)}</b></div>
          <div><span>Member benefit</span><b>10% off station rates</b></div>
          <div><span>Membership fee</span><b>None</b></div>
        </div>
        <div className="callout">Active members can top up their wallet. Renewing an active membership extends it from its current expiry date.</div>
      </Modal>}
      {add && <Modal title="New customer" onClose={() => setAdd(false)} foot={<><button className="btn" onClick={() => setAdd(false)}>Cancel</button><button className="btn primary" disabled={!n.trim() || !customerCredentials(p)} onClick={async () => { const result = await addCustomer(n.trim(), p); if (!result) return say("Unable to save customer. Check the name and phone number."); if (result.queued) { setCreatedCredentials({ name: n.trim(), ...result.credentials, queued: true }); setAdd(false); setN(""); setP(""); say("Customer saved on this device"); return; } setCreatedCredentials({ name: n.trim(), ...result.credentials }); setAdd(false); setN(""); setP(""); say("Customer saved"); }}>Save customer</button></>}>
        <label>Full name<input value={n} onChange={(e) => setN(e.target.value)} /></label>
        <label>Phone<input value={p} placeholder="03XX-XXXXXXX" onChange={(e) => setP(e.target.value)} /></label>
        {customerCredentials(p) && <div className="callout">
          <b>Generated login details</b>
          <div className="line"><span>Username</span><b>{customerCredentials(p).username}</b></div>
          <div className="line"><span>Password</span><b>{customerCredentials(p).password}</b></div>
        </div>}
      </Modal>}
      {createdCredentials && <Modal title="Customer credentials" onClose={() => setCreatedCredentials(null)} foot={<button className="btn primary" onClick={() => setCreatedCredentials(null)}>Done</button>}>
        <p><b>{createdCredentials.name}</b> {createdCredentials.queued ? "is saved on this device and will be created after sync." : "was created successfully."}</p>
        <div className="receipt">
          <div><span>Username</span><b>{createdCredentials.username}</b></div>
          <div><span>Password</span><b>{createdCredentials.password}</b></div>
        </div>
        <div className="callout">The username is the full phone number and the password is its last four digits.</div>
      </Modal>}
      {editing && <Modal title="Edit customer" onClose={() => setEditing(null)} foot={<><button className="btn" onClick={() => setEditing(null)}>Cancel</button><button className="btn primary" disabled={!editName.trim()} onClick={saveEdit}>Save changes</button></>}>
        <label>Full name<input value={editName} onChange={(event) => setEditName(event.target.value)} /></label>
        <label>Phone<input value={editPhone} placeholder="03XX-XXXXXXX" onChange={(event) => setEditPhone(event.target.value)} /></label>
      </Modal>}
      {deleting && <Modal title="Delete customer permanently?" onClose={() => setDeleting(null)} foot={<><button className="btn" onClick={() => setDeleting(null)}>Cancel</button><button className="btn danger" onClick={removeCustomer}>Delete customer</button></>}>
        <p><b>{deleting.name}</b> and all linked records will be permanently deleted.</p>
        <div className="callout warn">This removes the wallet balance, session history, payments, loans, cafe orders, and refund requests. Any active session will be stopped. The audit log will record this deletion. This cannot be undone.</div>
      </Modal>}
    </>
  );
}
