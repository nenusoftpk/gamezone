"use client";

import { useStore, useNow, money, cost, elapsed, dateStr, timeStr } from "@/lib/store";
import { Icon, PageHead } from "@/components/ui";

const durationText = (minutes) => {
  const total = Math.max(0, Math.floor(minutes));
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  if (hours) return `${hours}h ${remainder}m`;
  return `${remainder}m`;
};

export default function CustomerDashboard() {
  const { db } = useStore();
  const now = useNow();
  if (!db) return null;

  const customerId = db.user.customerId;
  const customer = db.customers.find((entry) => entry.id === customerId);
  if (!customer) return <div className="panel pad">Customer account could not be found.</div>;

  const topups = db.ledger.filter((entry) => entry.customerId === customerId && entry.type === "topup");
  const topupTotal = topups.reduce((total, entry) => total + entry.amount, 0);
  const sessions = db.sessions.filter((entry) => entry.customerId === customerId);
  const spentTotal = sessions.reduce((total, entry) => total + (entry.amount || 0), 0);
  const activeStations = db.stations.filter((station) => station.active?.customerId === customerId);

  return (
    <>
      <PageHead title="My dashboard" sub={`Welcome, ${customer.name}`} />
      <div className="kpis">
        <div className="kpi"><span>Wallet balance</span><b>{money(customer.balance)}</b><small>Available remaining amount</small></div>
        <div className="kpi"><span>Total top-ups</span><b>{money(topupTotal)}</b><small>Added to your wallet</small></div>
        <div className="kpi"><span>Total played</span><b>{money(spentTotal)}</b><small>Across your game sessions</small></div>
        <div className="kpi"><span>Sessions</span><b>{sessions.length}</b><small>Your game session history</small></div>
      </div>

      <section className="panel pad customer-active-section">
        <div className="customer-active-heading">
          <div className="customer-active-heading-icon"><Icon n="board" size={20} /></div>
          <div><h3>Current active game</h3><p>Your live session and play details</p></div>
        </div>
        {activeStations.length === 0 && <div className="customer-session-empty">
          <span className="customer-session-empty-icon"><Icon n="board" size={22} /></span>
          <b>No active game right now</b>
          <span>When you start playing, your station and session details will appear here.</span>
        </div>}
        {activeStations.map((station) => {
          const active = station.active;
          const elapsedMinutes = elapsed(active, now) / 60000;
          return (
            <div className="customer-session-card" key={station.id}>
              <div className="customer-session-top">
                <div className="customer-session-station"><span className="customer-session-station-icon"><Icon n="grid" size={17} /></span>
                  <div><small>YOUR STATION</small><b>{station.name}</b></div>
                </div>
                <span className={"customer-session-status" + (active.pausedAt ? " is-paused" : "")}>
                  <i />{active.pausedAt ? "Paused" : "In progress"}
                </span>
              </div>
              <div className="customer-session-game">{active.game}</div>
              <div className="customer-session-start"><Icon n="clock" size={15} />Started {dateStr(active.t0)} at {timeStr(active.t0)}</div>
              <div className="customer-session-metrics">
                <div className="customer-session-metric"><span><Icon n="clock" size={14} /> PLAY TIME</span><b>{durationText(elapsedMinutes)}</b></div>
                <div className="customer-session-metric customer-session-cost"><span><Icon n="wallet" size={14} /> CURRENT BILL</span><b>{money(cost(active, now))}</b></div>
              </div>
            </div>
          );
        })}
      </section>

      <section className="panel pad" style={{ marginTop: 16 }}>
        <h3>My recent top-ups</h3>
        {topups.slice(0, 10).map((entry) => (
          <div className="line" key={entry.id}>
            <span>{dateStr(entry.t)} · {timeStr(entry.t)}<br /><small className="muted">{entry.method}</small></span>
            <b className="pos">+{money(entry.amount)}</b>
          </div>
        ))}
        {!topups.length && <p className="muted">No top-ups found for your account.</p>}
      </section>
    </>
  );
}
