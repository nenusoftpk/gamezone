"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useStore, HOME } from "@/lib/store";
import { Icon, Avatar, BrandLogo, TableEnhancer } from "@/components/ui";

const NAV = {
  customer: [
    ["Customer", [["/customer-dashboard", "My dashboard", "chart"]]],
  ],
  employee: [
    ["Counter", [["/board", "Live board", "board"], ["/checkout", "Bills to check out", "file"], ["/customers", "Customers", "users"], ["/cash", "Cash collection", "wallet"], ["/cafe-orders", "Cafe orders", "box"], ["/inventory", "Cafe inventory", "box"], ["/refund-requests", "Refund requests", "undo"], ["/history", "Game history", "clock"]]],
    ["Finance", [["/revenue", "Revenue", "chart"], ["/loans", "Customer loans", "wallet"], ["/expenses", "Employee expenses", "file"]]],
  ],
  admin: [
    ["Overview", [["/dashboard", "Dashboard", "chart"], ["/board", "Live board", "board"], ["/checkout", "Bills to check out", "file"], ["/customers", "Customers", "users"]]],
    ["Money", [["/cash", "Cash collection", "wallet"], ["/revenue", "Revenue", "chart"], ["/loans", "Customer loans", "wallet"], ["/expenses", "Admin expenses", "file"], ["/reports", "Reports", "file"], ["/refunds", "Refunds", "undo"], ["/history", "Game history", "clock"]]],
    ["Setup", [["/stations", "Stations & rates", "grid"], ["/packages", "Packages", "box"], ["/inventory", "Inventory", "box"], ["/cafe-orders", "Cafe orders", "box"], ["/employees", "Employees", "users"], ["/audit", "Audit log", "shield"], ["/settings", "Settings", "gear"], ["/account", "Change password", "shield"]]],
  ],
  superadmin: [["Platform", [["/platform", "Overview", "chart"], ["/tenants", "Branches", "building"], ["/plans", "Plans", "box"], ["/subscriptions", "Payments", "wallet"], ["/resources", "Downloads & demos", "file"], ["/platform-audit", "Platform audit", "shield"], ["/account", "Change password", "shield"]]]],
};
export default function Shell({ children }) {
  const { db, logout, say, authReady, branchSyncError, offlineMode, networkOnline, offlineQueue, isSyncing, syncOfflineChanges, discardOfflineCommand, retryOfflineCommand } = useStore();
  const path = usePathname(), router = useRouter();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const role = db?.user?.role;
  const allowed = role && NAV[role].some(([, ls]) => ls.some(([h]) => path === h || path.startsWith(h + "/")));
  useEffect(() => {
    if (!authReady || !db) return;
    if (!db.user) router.replace("/login");
    else if (!allowed) router.replace(HOME[role]); // role guard
  }, [authReady, db, allowed, role, router]);
  useEffect(() => {
    if (!drawerOpen) return;
    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event) => { if (event.key === "Escape") setDrawerOpen(false); };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", closeOnEscape);
    };
  }, [drawerOpen]);
  if (!authReady || !db?.user || !allowed) return <div className="boot">Loading…</div>;
  const u = db.user;
  const isBranchStaff = role === "admin" || role === "employee";
  const hasSyncConflict = offlineQueue.some((entry) => entry.status === "conflict");
  const syncStatus = offlineMode || !networkOnline
    ? "Offline — changes are saved on this device"
    : isSyncing
      ? "Syncing changes with the server…"
      : hasSyncConflict
        ? "Sync needs review"
        : offlineQueue.length
          ? `${offlineQueue.length} change${offlineQueue.length === 1 ? "" : "s"} waiting to sync`
          : branchSyncError
            ? "Sync could not be confirmed"
            : "Sync complete — all changes are confirmed";
  return (
    <div className="shell">
      <header className="mobile-topbar">
        <button className="menu-toggle" onClick={() => setDrawerOpen(!drawerOpen)} aria-label={drawerOpen ? "Close navigation" : "Open navigation"} aria-expanded={drawerOpen} aria-controls="app-navigation">
          <Icon n={drawerOpen ? "close" : "menu"} />
        </button>
        <div className="mobile-brand"><BrandLogo size={34} /><div><b>Gaming Zone</b><small>{role === "superadmin" ? "Platform" : "Branch workspace"}</small></div></div>
        <Avatar name={u.name} />
      </header>
      {drawerOpen && <button className="drawer-scrim" onClick={() => setDrawerOpen(false)} aria-label="Close navigation" />}
      <aside className={"side" + (drawerOpen ? " open" : "")}>
        <div className="brand"><BrandLogo /><div><b>Gaming Zone</b><small>{role === "superadmin" ? "Platform" : "Lahore branch"}</small></div></div>
        <nav id="app-navigation">{NAV[role].map(([g, links]) => (
          <div key={g} className="grp"><small>{g}</small>{links.map(([h, l, i]) => <Link key={h + l} href={h} onClick={() => setDrawerOpen(false)} className={"nav" + (path === h || path.startsWith(h + "/") ? " on" : "")}><Icon n={i} />{l}</Link>)}</div>
        ))}</nav>
        <div className="side-foot">
          <div className="me"><Avatar name={u.name} /><div><b>{u.name}</b><small>{u.role}</small></div></div>
          <button className="nav" onClick={async () => {
            setDrawerOpen(false);
            try {
              await logout();
              router.replace("/login");
            } catch {
              say("Could not securely sign out. Please try again.");
            }
          }}><Icon n="out" />Sign out</button>
        </div>
      </aside>
      <main className="main">
        {isBranchStaff && <section className={"callout" + (offlineMode || !networkOnline || offlineQueue.length > 0 || branchSyncError ? " warn" : "")} role="status">
          <div className="line">
            <b>{syncStatus}</b>
            {!!offlineQueue.length && !hasSyncConflict && <button className="btn sm" disabled={offlineMode || !networkOnline || isSyncing} onClick={syncOfflineChanges}>
              {isSyncing ? "Syncing…" : "Sync now"}
            </button>}
          </div>
          {(offlineMode || offlineQueue.length > 0) && <p>Changes update this device immediately. They are still pending server confirmation and may need review if another user changed the branch.</p>}
          {!!offlineQueue.length && <details>
            <summary>{offlineQueue.length} queued action{offlineQueue.length === 1 ? "" : "s"}</summary>
            <ul>{offlineQueue.map((entry) => <li key={entry.id}>
              <b>{entry.action}</b> · {new Date(entry.createdAt).toLocaleString()}
              {entry.error && <div>{entry.error}</div>}
              {entry.status === "conflict" && <pre>{JSON.stringify(entry.payload, null, 2)}</pre>}
              <div className="line">
                {entry.status === "conflict" && <button className="btn sm" disabled={offlineMode || !networkOnline} onClick={() => retryOfflineCommand(entry.id)}>Retry after review</button>}
                <button className="btn sm danger" onClick={() => discardOfflineCommand(entry.id)}>Discard</button>
              </div>
            </li>)}</ul>
          </details>}
        </section>}
        {branchSyncError && role !== "superadmin" && <div className="callout warn" role="alert">{branchSyncError}</div>}
        {children}<TableEnhancer />
      </main>
    </div>
  );
}
