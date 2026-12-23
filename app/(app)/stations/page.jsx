"use client";
import { useEffect, useState } from "react";
import { useStore, RATES, money } from "@/lib/store";
import { Modal, PageHead } from "@/components/ui";
import { STATION_LIMIT_REACHED_MESSAGE } from "@/lib/station-limits";

const EMPTY_FORM = { name: "", room: "", model: "", perMinute: "5", per30Minutes: "150", perHour: "300" };
const asRates = (form) => ({
  perMinute: Number(form.perMinute),
  per30Minutes: Number(form.per30Minutes),
  perHour: Number(form.perHour),
});

export default function Stations() {
  const { db, addStation, setStation, setStationPower, deleteStation, say, offlineQueue, discardOfflineCommand } = useStore();
  const [adding, setAdding] = useState(false), [editing, setEditing] = useState(null), [deleting, setDeleting] = useState(null), [busy, setBusy] = useState(false), [form, setForm] = useState(EMPTY_FORM);
  const [deviceByStation, setDeviceByStation] = useState({}), [devicesLoaded, setDevicesLoaded] = useState(false);
  const [deviceError, setDeviceError] = useState(""), [deviceDialog, setDeviceDialog] = useState(null);
  const [deviceKey, setDeviceKey] = useState(""), [deviceEndpoint, setDeviceEndpoint] = useState("");
  const [deviceBusy, setDeviceBusy] = useState(false), [powerBusy, setPowerBusy] = useState("");
  const admin = db?.user?.role === "admin";

  useEffect(() => {
    if (!admin) return undefined;
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch("/api/branch/stations/devices", { cache: "no-store" });
        let result;
        try { result = await response.json(); } catch { throw new Error("ESP32 status service returned an invalid response."); }
        if (!response.ok) throw new Error(result.error || "Could not load ESP32 status.");
        if (!active) return;
        setDeviceByStation(Object.fromEntries(result.devices.map((device) => [String(device.stationId), device])));
        setDevicesLoaded(true);
        setDeviceError("");
      } catch (error) {
        if (active) setDeviceError(error.message || "Could not load ESP32 status.");
      }
    };
    refresh();
    const timer = window.setInterval(refresh, 12000);
    return () => { active = false; window.clearInterval(timer); };
  }, [admin]);

  if (!db) return null;

  const validRates = [form.perMinute, form.per30Minutes, form.perHour]
    .every((rate) => rate !== "" && Number.isFinite(Number(rate)) && Number(rate) > 0);
  const openAddStation = async () => {
    if (Number.isSafeInteger(db.user.stationLimit) && db.stations.length >= db.user.stationLimit) {
      for (const entry of offlineQueue.filter((queued) => queued.action === "station.create" && queued.error === STATION_LIMIT_REACHED_MESSAGE)) {
        await discardOfflineCommand(entry.id);
      }
      say(STATION_LIMIT_REACHED_MESSAGE);
      return;
    }
    setForm(EMPTY_FORM);
    setAdding(true);
  };
  const saveStation = async () => {
    const result = await addStation(form.name, form.room, form.model, asRates(form));
    if (typeof result === "string") {
      say(result);
      return;
    }
    if (!result) {
      say("Unable to add station. Check the details and use a unique name.");
      return;
    }
    setAdding(false);
    setForm(EMPTY_FORM);
    say("Station added");
  };
  const saveRates = async () => {
    if (!await setStation(editing.id, {
      ratePerMinute: Number(form.perMinute),
      ratePer30Minutes: Number(form.per30Minutes),
      ratePerHour: Number(form.perHour),
    })) {
      say("Unable to update station rates");
      return;
    }
    setEditing(null);
    setForm(EMPTY_FORM);
    say("Station rates updated for future sessions");
  };
  const confirmDelete = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      if (!await deleteStation(deleting.id)) {
        say("Unable to delete station. Check its status and try again.");
        return;
      }
      setDeleting(null);
      say("Station deleted");
    } finally {
      setBusy(false);
    }
  };
  const openRates = (station) => {
    setForm({
      ...EMPTY_FORM,
      perMinute: String(station.ratePerMinute ?? RATES[station.plan] / 60),
      per30Minutes: String(station.ratePer30Minutes ?? RATES[station.plan] / 2),
      perHour: String(station.ratePerHour ?? RATES[station.plan]),
    });
    setEditing(station);
  };
  const closeModal = () => { setAdding(false); setEditing(null); setForm(EMPTY_FORM); };
  const openDeviceDialog = (station) => {
    setDeviceDialog(station);
    setDeviceKey("");
    setDeviceEndpoint("");
    setDeviceError("");
  };
  const closeDeviceDialog = () => {
    if (deviceBusy) return;
    setDeviceDialog(null);
    setDeviceKey("");
    setDeviceEndpoint("");
  };
  const generateDeviceKey = async () => {
    if (!deviceDialog || deviceBusy) return;
    setDeviceBusy(true);
    setDeviceError("");
    try {
      const response = await fetch("/api/branch/stations/devices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stationId: deviceDialog.id }),
      });
      let result;
      try { result = await response.json(); } catch { throw new Error("ESP32 pairing service returned an invalid response."); }
      if (!response.ok) throw new Error(result.error || "Could not pair the ESP32.");
      setDeviceKey(result.deviceKey);
      setDeviceEndpoint(result.endpoint);
      setDeviceByStation((current) => ({
        ...current,
        [String(deviceDialog.id)]: { ...(current[String(deviceDialog.id)] || {}), paired: true, online: false },
      }));
      setDevicesLoaded(true);
    } catch (error) {
      setDeviceError(error.message || "Could not pair the ESP32.");
    } finally {
      setDeviceBusy(false);
    }
  };
  const copyExistingDeviceKey = async () => {
    if (!deviceDialog || deviceBusy) return;
    setDeviceBusy(true);
    setDeviceError("");
    try {
      const query = new URLSearchParams({
        stationId: String(deviceDialog.id),
        revealKey: "1",
      });
      const response = await fetch(`/api/branch/stations/devices?${query}`, { cache: "no-store" });
      let result;
      try { result = await response.json(); } catch { throw new Error("ESP32 key service returned an invalid response."); }
      if (!response.ok) throw new Error(result.error || "Could not retrieve the ESP32 key.");
      setDeviceKey(result.deviceKey);
      setDeviceEndpoint(result.endpoint);
      try {
        await navigator.clipboard.writeText(result.deviceKey);
        say("ESP32 key copied");
      } catch {
        setDeviceError("Key loaded, but could not copy it. Select and copy it manually.");
      }
    } catch (error) {
      setDeviceError(error.message || "Could not retrieve the ESP32 key.");
    } finally {
      setDeviceBusy(false);
    }
  };
  const unpairDevice = async () => {
    if (!deviceDialog || deviceBusy) return;
    setDeviceBusy(true);
    setDeviceError("");
    try {
      const response = await fetch("/api/branch/stations/devices", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stationId: deviceDialog.id }),
      });
      let result;
      try { result = await response.json(); } catch { throw new Error("ESP32 pairing service returned an invalid response."); }
      if (!response.ok) throw new Error(result.error || "Could not unpair the ESP32.");
      setDeviceKey("");
      setDeviceByStation((current) => {
        const next = { ...current };
        delete next[String(deviceDialog.id)];
        return next;
      });
      setDevicesLoaded(true);
      setDeviceDialog(null);
    } catch (error) {
      setDeviceError(error.message || "Could not unpair the ESP32.");
    } finally {
      setDeviceBusy(false);
    }
  };
  const copyDeviceKey = async () => {
    try {
      await navigator.clipboard.writeText(deviceKey);
      say("ESP32 key copied");
    } catch {
      setDeviceError("Could not copy the key. Select and copy it manually.");
    }
  };
  const togglePower = async (station) => {
    const nextOn = !station.powerDesired;
    setPowerBusy(String(station.id));
    if (!await setStationPower(station.id, nextOn)) {
      say("Could not change station power. Check the ESP32 connection.");
    } else if (!nextOn && !deviceByStation[String(station.id)]?.online) {
      say(`${station.name} power OFF will apply when its ESP32 reconnects`);
    } else {
      say(`${station.name} power ${nextOn ? "ON" : "OFF"} requested`);
    }
    setPowerBusy("");
  };
  const fields = (
    <>
      {adding && <>
        <label>Station name<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
        <label>Room<input value={form.room} onChange={(event) => setForm({ ...form, room: event.target.value })} /></label>
        <label>Model / type<input list="station-model-options" placeholder="Choose or enter a model" value={form.model} onChange={(event) => setForm({ ...form, model: event.target.value })} />
          <datalist id="station-model-options">
            <option value="PS5" />
            <option value="PS4" />
            <option value="PC" />
            <option value="VR" />
          </datalist>
        </label>
      </>}
      <label>Per-minute rate (Rs)<input type="number" min="0.01" step="0.01" value={form.perMinute} onChange={(event) => setForm({ ...form, perMinute: event.target.value })} /></label>
      <label>30-minute rate (Rs)<input type="number" min="0.01" step="0.01" value={form.per30Minutes} onChange={(event) => setForm({ ...form, per30Minutes: event.target.value })} /></label>
      <label>1-hour rate (Rs)<input type="number" min="0.01" step="0.01" value={form.perHour} onChange={(event) => setForm({ ...form, perHour: event.target.value })} /></label>
      <p className="muted">Per-minute billing charges each minute. A 30-minute block includes 5 minutes grace; an hourly block includes 10 minutes grace. After grace, another 30-minute block is charged.</p>
    </>
  );

  return (
    <>
      <PageHead title="Stations & rates" sub="New rates apply to future sessions. Running sessions keep their saved rates.">
        {admin && <button className="btn primary" onClick={openAddStation}>Add station</button>}
      </PageHead>
      {deviceError && <div className="callout warn" role="alert">{deviceError}</div>}
      <div className="panel stations-panel"><table className="stations-table">
        <thead><tr><th className="station-col">Station</th><th className="room-col">Room</th><th className="model-col">Model</th><th className="rate-col r">Per minute</th><th className="rate-col r">30 minutes</th><th className="rate-col r">1 hour</th><th className="availability-col">Availability</th><th className="power-col">ESP32 power</th>{admin && <th className="actions-col">Actions</th>}</tr></thead>
        <tbody>{db.stations.map((station) => (
          <tr key={station.id}><td className="station-col"><b>{station.name}</b></td><td className="room-col">{station.room}</td><td className="model-col">{station.model}</td>
            <td className="rate-col r">{money(station.ratePerMinute ?? RATES[station.plan] / 60)}</td>
            <td className="rate-col r">{money(station.ratePer30Minutes ?? RATES[station.plan] / 2)}</td>
            <td className="rate-col r">{money(station.ratePerHour ?? RATES[station.plan])}</td>
            <td className="availability-col"><button className={"switch" + (station.status === "ok" ? " on" : "")} disabled={!!station.active || !admin} onClick={async () => {
              if (await setStation(station.id, { status: station.status === "ok" ? "maintenance" : "ok" })) say("Station status updated");
              else say("Unable to update station status");
            }} aria-label={`Toggle ${station.name}`} title={station.active ? "End the running session first" : ""} /></td>
            <td className="power-col">
              {!admin ? <span className={"badge " + (station.powerDesired ? "live" : "paused")}>{station.powerDesired ? "Power ON" : "Power OFF"}</span> : <>
              <div className="station-power-controls">
                <span className={"badge " + (deviceByStation[String(station.id)]?.online ? "live" : deviceByStation[String(station.id)]?.paired ? "low" : "")}>
                  {!devicesLoaded ? "Checking" : deviceByStation[String(station.id)]?.online ? "ESP32 online" : deviceByStation[String(station.id)]?.paired ? "ESP32 offline" : "Not paired"}
                </span>
                <button className={"btn sm " + (station.powerDesired ? "danger" : "primary")}
                  disabled={!admin || !devicesLoaded || !deviceByStation[String(station.id)]?.paired || (!station.powerDesired && !deviceByStation[String(station.id)]?.online) || !!station.active || powerBusy === String(station.id)}
                  onClick={() => togglePower(station)}
                  title={!deviceByStation[String(station.id)]?.paired ? "Pair an ESP32 with this station first" : !station.powerDesired && !deviceByStation[String(station.id)]?.online ? "Connect the ESP32 before turning the station on" : station.active ? "Station power follows the active session" : ""}
                  aria-label={`Turn ${station.name} ${station.powerDesired ? "off" : "on"}`}>
                  {powerBusy === String(station.id) ? "Sending…" : station.powerDesired ? "Turn off" : "Turn on"}
                </button>
              </div>
              </>}
            </td>
            {admin && <td className="actions-col">
              <div className="stations-actions">
                <button className="btn sm" onClick={() => openRates(station)}>Edit rates</button>
                <button className="btn sm" onClick={() => openDeviceDialog(station)}>ESP32 setup</button>
                <button className="btn sm danger" disabled={!!station.active || !!deviceByStation[String(station.id)]?.paired} title={station.active ? "End the running session first" : deviceByStation[String(station.id)]?.paired ? "Unpair the ESP32 first" : "Delete station"} onClick={() => setDeleting(station)}>Delete</button>
              </div>
            </td>}
          </tr>
        ))}</tbody>
      </table></div>

      {adding && <Modal title="Add station" onClose={closeModal} foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn primary" disabled={!form.name.trim() || !form.room.trim() || !form.model.trim() || !validRates} onClick={saveStation}>Add station</button></>}>{fields}</Modal>}
      {editing && <Modal title={`Edit rates · ${editing.name}`} onClose={closeModal} foot={<><button className="btn" onClick={closeModal}>Cancel</button><button className="btn primary" disabled={!validRates} onClick={saveRates}>Save rates</button></>}>{fields}</Modal>}
      {deviceDialog && <Modal title={`ESP32 setup · ${deviceDialog.name}`} onClose={closeDeviceDialog} foot={<button className="btn" disabled={deviceBusy} onClick={closeDeviceDialog}>Close</button>}>
        <p>Pair one ESP32 relay module to this station. Generating a new key invalidates the previous key.</p>
        <div className="callout warn">Power is a separate control from station availability. Turning power off is blocked while a session is active.</div>
        {deviceKey ? <>
          <label>One-time device key<input readOnly value={deviceKey} /></label>
          <button className="btn sm" onClick={copyDeviceKey}>Copy key</button>
          <p className="muted">Join the ESP32 hotspot <code>GameZone-Setup</code> (password <code>gamezone123</code>), then open <code>http://192.168.4.1/setup</code>. Enter this key and the station Wi-Fi details there; you do not need to reflash the firmware. API endpoint: <code>{deviceEndpoint}</code>.</p>
        </> : <>
          <p>{deviceByStation[String(deviceDialog.id)]?.paired ? "This station is paired. Rotating the key disconnects its ESP32 until the new key is saved in its setup page." : "No ESP32 is paired to this station yet."}</p>
          <button className="btn primary" disabled={deviceBusy || !!deviceDialog.active} onClick={generateDeviceKey}>{deviceBusy ? "Generating…" : deviceByStation[String(deviceDialog.id)]?.paired ? "Rotate device key" : "Generate pairing key"}</button>{" "}
          {deviceByStation[String(deviceDialog.id)]?.paired && <button className="btn" disabled={deviceBusy} onClick={copyExistingDeviceKey}>Copy same key</button>}{" "}
          {deviceByStation[String(deviceDialog.id)]?.paired && <button className="btn danger" disabled={deviceBusy || deviceDialog.powerDesired || !!deviceDialog.active} onClick={unpairDevice}>Unpair ESP32</button>}
          {deviceDialog.active && <p className="muted">End the running session before pairing, rotating, or unpairing the ESP32.</p>}
          {deviceByStation[String(deviceDialog.id)]?.paired && deviceDialog.powerDesired && <p className="muted">Request power off from the station row before unpairing.</p>}
        </>}
        {deviceError && <div className="callout warn" role="alert">{deviceError}</div>}
      </Modal>}
      {deleting && <Modal title={`Delete ${deleting.name}?`} onClose={() => !busy && setDeleting(null)} foot={<>
        <button className="btn" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button>
        <button className="btn danger" disabled={busy} onClick={confirmDelete}>{busy ? "Deleting…" : "Delete station"}</button>
      </>}>
        <p>This permanently removes the station from the active station list. Past session records remain.</p>
        <div className="callout warn">Stations with an active session cannot be deleted.</div>
      </Modal>}
    </>
  );
}
