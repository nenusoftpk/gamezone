"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AUDIT, EMP, EQUIP0, GAMES_LIB, PKG0, REF0, STOCK0 } from "@/lib/data";
import { getDemoVideoSource, isSecureWebUrl } from "@/lib/resources";
import { DAY, MIN, stationRates } from "@/lib/billing";
import { acknowledgeBranchCommand, cacheActiveBranch, cacheBranch, clearCachedBranch, getBranchQueue, getCachedBranch, getServerBranch, queueAndCacheBranch, queueBranchCommand, removeQueuedCommand, updateQueuedCommand } from "@/lib/offline-db";
import { applyOfflineCommand, prepareOfflinePayload } from "@/lib/offline-commands";
import { STATION_LIMIT_REACHED_MESSAGE } from "@/lib/station-limits";

export { DAY, MEMBERSHIP_DAYS, MEMBER_DISCOUNT, MIN, RATES, cost, customerRates, elapsed, gameRates, isActiveMember, stationRates } from "@/lib/billing";
export const GAMES = ["EA FC 26", "Tekken 8", "Spider-Man 2", "God of War Ragnarök", "UFC 5", "Gran Turismo 7", "It Takes Two", "Call of Duty"];
export const money = (n) => "Rs " + Math.round(n).toLocaleString("en-PK");
export const clock = (ms) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((v) => String(v).padStart(2, "0")).join(":");
};
export const timeStr = (t) => new Date(t).toLocaleTimeString("en-PK", { hour: "2-digit", minute: "2-digit" });
export const dateStr = (t) => new Date(t).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
export const HOME = { employee: "/board", admin: "/dashboard", superadmin: "/platform", customer: "/customer-dashboard" };

export const customerCredentials = (phone) => {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 4) return null;
  return { username: digits, password: digits.slice(-4) };
};

const BRANCH_DATA_KEYS = ["customers", "stations", "sessions", "ledger", "employees", "accounts", "equipment", "gamesLibrary", "packages", "cafeStock", "cafeOrders", "refunds", "shifts", "shiftProfiles", "cashHandovers", "audit", "expenses", "customerCredits", "payroll"];
const branchPayload = (data) => Object.fromEntries(BRANCH_DATA_KEYS.map((key) => [
  key,
  key === "accounts"
    ? (data?.accounts || []).filter((account) => account.role === "employee")
    : data?.[key] || (key === "packages" ? PKG0.map((pack) => ({ ...pack })) : []),
]));
const initialBranchPayload = (data, account) => {
  const knownAdmins = [
    ...(data.branchAdminBootstrap || []),
    ...(data.accounts || []).filter((entry) => entry.role === "admin"),
  ];
  const isLegacyBranch = knownAdmins.some((entry) => String(entry.id) === String(account.id)
    && String(entry.tenantId) === String(account.tenantId));
  if (isLegacyBranch) return branchPayload(data);
  const fresh = branchPayload(seed());
  for (const key of ["customers", "sessions", "ledger", "employees", "accounts", "cafeOrders", "refunds", "shifts", "shiftProfiles", "cashHandovers", "audit", "expenses", "customerCredits", "payroll"]) {
    fresh[key] = [];
  }
  fresh.stations = fresh.stations.slice(0, 1).map((station) => ({ ...station, active: null, powerDesired: false }));
  return fresh;
};
const parseResponse = async (response, fallback) => {
  let result;
  try { result = await response.json(); } catch { throw new Error(fallback); }
  if (!response.ok) {
    const error = new Error(result.error || fallback);
    error.status = response.status;
    throw error;
  }
  return result;
};
const withBranchData = (current, data, account) => ({
  ...current,
  ...data,
  user: {
    id: account.id,
    role: account.role,
    name: account.name,
    tenantId: String(account.tenantId),
    stationLimit: account.stationLimit,
    employeeId: account.employeeId,
    customerId: account.customerId,
  },
  accounts: [
    ...(current.accounts || []).filter((entry) => entry.role === "admin" && String(entry.tenantId) === String(account.tenantId))
      .map(({ password, passwordHash, ...entry }) => entry),
    ...data.accounts,
  ],
  tenants: current.tenants || [],
  plans: current.plans || {},
  payments: current.payments || [],
  resources: current.resources || { mobileUrl: "", desktopUrl: "", videos: [] },
  platformReady: true,
  branchAdminBootstrap: [],
});
const customerView = (data, account) => ({
  user: { id: data.customer.id, role: "customer", name: data.customer.name, tenantId: account.tenantId, customerId: data.customer.id },
  customers: [data.customer],
  stations: data.activeStations,
  sessions: data.sessions,
  ledger: data.topups,
  customerOnly: true,
});

const seed = () => {
  const t = Date.now();
  const mk = (id, name, room, model, plan, active = null, status = "ok") => ({ id, name, room, model, plan, active, status });
  const act = (customerId, game, players, rate, mins, paused = 0) => ({
    customerId, game, players, rate, by: "Hina Qureshi", t0: t - mins * MIN, pausedMs: paused ? 6 * MIN : 0, pausedAt: paused ? t - paused * MIN : 0,
  });
  const hist = [[0, "EA FC 26", "PS5-04", 45, 225, 40], [2, "Spider-Man 2", "PS5-07", 90, 675, 95], [1, "UFC 5", "PS5-02", 30, 150, 150], [4, "Tekken 8", "PS5-05", 60, 300, 210], [3, "God of War Ragnarök", "PS5-03", 75, 375, 260], [2, "Gran Turismo 7", "PS5-08", 120, 900, 330]]
    .map(([c, g, s, d, amt, agoM], i) => ({ id: "S" + (100 + i), customerId: c, game: g, station: s, minutes: d, amount: amt, by: i % 2 ? "Zain Abbas" : "Hina Qureshi", t: t - agoM * MIN }));
  const tp = (n, agoM, c, amount, method, by = "Hina Qureshi") => ({ id: "L" + n, no: "R-100" + n, t: t - agoM * MIN, customerId: c, type: "topup", amount, method, ref: "", by });
  const ids = { "Bilal Ahmed": 3, "Hamza Khan": 1, "Sara Malik": 2 };
  return {
    user: null,
    customers: [
      { id: 0, name: "Ali Raza", phone: "0300-1234567", balance: 1200 },
      { id: 1, name: "Hamza Khan", phone: "0321-7654321", balance: 240 },
      { id: 2, name: "Sara Malik", phone: "0333-4455667", balance: 2500 },
      { id: 3, name: "Bilal Ahmed", phone: "0345-9988776", balance: 80 },
      { id: 4, name: "Usman Tariq", phone: "0312-5550199", balance: 600 },
    ],
    stations: [
      mk(1, "PS5-01", "Main hall", "PS5 Slim", "Standard", act(0, "EA FC 26", 2, 300, 38)),
      mk(2, "PS5-02", "Main hall", "PS5 Slim", "Standard"),
      mk(3, "PS5-03", "Main hall", "PS5 Slim", "Standard", act(1, "Tekken 8", 2, 300, 17)),
      mk(4, "PS5-04", "Main hall", "PS5 Slim", "Standard"),
      mk(5, "PS5-05", "Lounge", "PS5 Pro", "Peak"),
      mk(6, "PS5-06", "Lounge", "PS5 Pro", "Peak", act(2, "God of War Ragnarök", 1, 360, 52, 2)),
      mk(7, "PS5-07", "VIP room", "PS5 Pro", "VIP room"),
      mk(8, "PS5-08", "VIP room", "PS5 Pro", "VIP room", null, "maintenance"),
    ],
    sessions: hist,
    ledger: [tp(1, 20, 0, 1000, "Cash"), tp(2, 95, 2, 2000, "Easypaisa"), tp(3, 210, 4, 1000, "JazzCash"), tp(4, 300, 3, 500, "Cash", "Zain Abbas")],
    equipment: EQUIP0.map((item) => ({ ...item })),
    gamesLibrary: GAMES_LIB.map((game) => ({ ...game })),
    packages: PKG0.map((pack) => ({ ...pack })),
    cafeStock: STOCK0.map((item) => ({ ...item })),
    cafeOrders: [],
    refunds: REF0.map((r) => ({ id: r.id, customerId: ids[r.who] ?? null, amt: r.amt, why: r.why, by: r.by, st: r.st, t: r.t })),
    shifts: [{ id: 1, by: "Zain Abbas", t: t - 14 * 3600000, expected: 5400, counted: 5400 }, { id: 2, by: "Hina Qureshi", t: t - 26 * 3600000, expected: 4200, counted: 4150 }],
    shiftProfiles: [
      { id: "shift-morning", name: "Morning", username: "morning", on: true },
      { id: "shift-evening", name: "Evening", username: "evening", on: true },
      { id: "shift-night", name: "Night", username: "night", on: true },
    ],
    audit: AUDIT.map(([a, u, d, at]) => [a, u, d, at]),
    payroll: [],
    plans: { Basic: { price: 8000, stations: 8, employees: 5 }, Pro: { price: 15000, stations: 30, employees: 20 } },
    tenants: [
      { id: 1, name: "Gaming Zone Lahore", owner: "Ahmed Sheikh", plan: "Pro", status: "Active", renewsAt: t + 60 * DAY, on: true },
      { id: 2, name: "PlayHub Karachi", owner: "Raheel Khan", plan: "Basic", status: "Active", renewsAt: t + 20 * DAY, on: true },
      { id: 3, name: "Joystick Arena", owner: "Fahad Mir", plan: "Basic", status: "Trial", renewsAt: t + 4 * DAY, on: true },
      { id: 4, name: "Level Up Islamabad", owner: "Saad Butt", plan: "Pro", status: "Suspended", renewsAt: t - 9 * DAY, on: false },
    ],
    payments: [
      { id: 1, tenantId: 1, amt: 15000, t: t - 3 * DAY, method: "Bank transfer", ref: "TRX-88231" },
      { id: 2, tenantId: 2, amt: 8000, t: t - 10 * DAY, method: "Easypaisa", ref: "EP-120045" },
    ],
    resources: { mobileUrl: "", desktopUrl: "", videos: [] },
    platformAudit: [["Branch suspended", "Platform Team", "Level Up Islamabad: payment overdue 9 days", t - 9 * DAY], ["Payment recorded", "Platform Team", "PlayHub Karachi · Rs 8,000", t - 10 * DAY]],
  };
};

const initialAccounts = (tenants) => [
  ...tenants.map((tenant, i) => ({
    id: `branch-admin-${tenant.id}`,
    username: ["admin", "playhub", "joystick", "levelup"][i] || `admin${tenant.id}`,
    password: "admin123",
    role: "admin",
    name: tenant.owner,
    tenantId: tenant.id,
    active: true,
  })),
  ...EMP.map((employee, i) => ({
    id: `employee-${employee.id}`,
    username: i === 0 ? "employee" : ["hina", "zain", "maryam"][i] || `employee${employee.id}`,
    password: i === 0 ? "emp123" : ["hina123", "zain1234", "maryam123"][i] || "employee123",
    role: "employee",
    name: employee.name,
    tenantId: tenants[0]?.id,
    employeeId: employee.id,
    active: employee.on,
  })),
];

const hydrate = (stored) => {
  const d = stored || seed();
  if (!d.resources) d.resources = { mobileUrl: "", desktopUrl: "", videos: [] };
  if (!Array.isArray(d.resources.videos)) d.resources.videos = [];
  if (typeof d.resources.mobileUrl !== "string") d.resources.mobileUrl = "";
  if (typeof d.resources.desktopUrl !== "string") d.resources.desktopUrl = "";
  if (!d.expenses) d.expenses = [];
  if (!d.customerCredits) d.customerCredits = [];
  if (!Array.isArray(d.payroll)) d.payroll = [];
  if (!Array.isArray(d.shiftProfiles)) d.shiftProfiles = [];
  if (!Array.isArray(d.cashHandovers)) d.cashHandovers = [];
  if (!d.equipment) d.equipment = EQUIP0.map((item) => ({ ...item }));
  if (!d.gamesLibrary) d.gamesLibrary = GAMES_LIB.map((game) => ({ ...game }));
  if (!d.cafeStock) d.cafeStock = STOCK0.map((item) => ({ ...item }));
  if (!d.cafeOrders) d.cafeOrders = [];
  d.sessions.forEach((session) => {
    if (session.paid === undefined) session.paid = session.amount;
    if (session.due === undefined) session.due = 0;
    if (!session.payments) session.payments = [];
    if (!session.billingMode) session.billingMode = "wallet";
    if (!session.rateUnit) session.rateUnit = "minute";
  });
  d.customers.forEach((customer) => {
    if (!Array.isArray(customer.membershipPlans)) customer.membershipPlans = [];
  });
  d.stations.forEach((station) => {
    const rates = stationRates(station);
    if (station.ratePerMinute === undefined) station.ratePerMinute = rates.perMinute;
    if (station.ratePer30Minutes === undefined) station.ratePer30Minutes = rates.per30Minutes;
    if (station.ratePerHour === undefined) station.ratePerHour = rates.perHour;
    if (station.active) {
      if (!station.active.billingMode) station.active.billingMode = "wallet";
      if (station.active.ratePerMinute === undefined) station.active.ratePerMinute = rates.perMinute;
      if (station.active.ratePer30Minutes === undefined) station.active.ratePer30Minutes = rates.per30Minutes;
      if (station.active.ratePerHour === undefined) station.active.ratePerHour = station.active.rate ?? rates.perHour;
      if (!station.active.rateUnit) station.active.rateUnit = "minute";
    }
  });
  if (!d.accounts) d.accounts = initialAccounts(d.tenants || []);
  d.platformReady = false;
  if (!Array.isArray(d.branchAdminBootstrap)) {
    d.branchAdminBootstrap = d.accounts.filter((account) => account.role === "admin").map((account) => ({ ...account }));
  }
  d.accounts = d.accounts.filter((account) => account.role !== "superadmin");
  const firstEmployeeAccount = d.accounts.find((account) => account.id === `employee-${EMP[0]?.id}`);
  if (firstEmployeeAccount?.username === "hina" && firstEmployeeAccount.password === "hina123") {
    firstEmployeeAccount.username = "employee";
    firstEmployeeAccount.password = "emp123";
  }
  if (!d.employees) d.employees = EMP.map((employee) => ({ ...employee, tenantId: d.tenants?.[0]?.id }));
  d.employees.forEach((employee) => {
    if (!employee.shiftName) employee.shiftName = employee.shift && employee.shift !== "Unassigned" ? employee.shift : "Unassigned";
  });
  const employeeNames = new Set([
    ...d.accounts.filter((account) => account.role === "employee").map((account) => account.name),
    ...d.employees.map((employee) => employee.name),
  ]);
  d.expenses.forEach((expense) => {
    if (!["admin", "employee"].includes(expense.recordedRole)) {
      expense.recordedRole = employeeNames.has(expense.by) ? "employee" : "admin";
    }
  });
  if (d.user && !d.user.id) {
    const account = d.accounts.find((x) => x.role === d.user.role && (x.role !== "admin" || x.tenantId === d.tenants?.[0]?.id));
    if (account) d.user = { id: account.id, role: account.role, name: account.name, tenantId: account.tenantId };
  }
  if (d.user?.role === "customer" && d.user.customerId === undefined) {
    const customer = d.customers.find((entry) => entry.name === d.user.name);
    if (customer) d.user.customerId = customer.id;
  }
  return d;
};

const Ctx = createContext(null);
let serverClockOffset = 0;
let lastClockSyncRequest = 0;
const syncServerClock = (serverTime, requestStartedAt) => {
  if (!Number.isFinite(serverTime) || requestStartedAt < lastClockSyncRequest) return;
  lastClockSyncRequest = requestStartedAt;
  serverClockOffset = serverTime - Date.now();
};
export const useStore = () => useContext(Ctx);
export function useNow() {
  const [n, setN] = useState(() => Date.now() + serverClockOffset);
  useEffect(() => { const i = setInterval(() => setN(Date.now() + serverClockOffset), 1000); return () => clearInterval(i); }, []);
  return n;
}

export function StoreProvider({ children }) {
  const [db, setDb] = useState(null);
  const currentUserRef = useRef(null);
  const [toast, setToast] = useState("");
  const [platformLoading, setPlatformLoading] = useState(false);
  const [platformError, setPlatformError] = useState("");
  const [resourcesError, setResourcesError] = useState("");
  const [branchSyncError, setBranchSyncError] = useState("");
  const [authReady, setAuthReady] = useState(false);
  const [offlineMode, setOfflineMode] = useState(false);
  const [networkOnline, setNetworkOnline] = useState(true);
  const [offlineQueue, setOfflineQueue] = useState([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const branchReady = useRef(false);
  const branchVersion = useRef(0);
  const branchSaving = useRef(false);
  const outboxSyncing = useRef(false);
  const queuedNotice = useRef(false);
  const syncQueuedCommandsRef = useRef(null);
  const rebuildLocalBranchRef = useRef(null);
  const refreshQueue = useCallback(async (account) => {
    if (!account || !["admin", "employee"].includes(account.role)) {
      setOfflineQueue([]);
      return [];
    }
    const entries = await getBranchQueue(account.tenantId, account.id, account.role);
    setOfflineQueue(entries);
    return entries;
  }, []);
  const persistBranchCache = useCallback(async (data, account, version) => {
    try {
      await cacheBranch(data, account, version);
    } catch (error) {
      console.error("Offline branch cache update failed:", error?.name || "UnknownError");
      setBranchSyncError("Branch data loaded online, but could not be saved for offline use.");
    }
  }, []);
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch((error) => console.error("Offline app shell registration failed:", error));
    }
    const onOnline = () => setNetworkOnline(true);
    const onOffline = () => setNetworkOnline(false);
    setNetworkOnline(navigator.onLine);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);
  useEffect(() => {
    let active = true;
    let cached;
    let cachedBranch = null;
    try { cached = hydrate(JSON.parse(localStorage.getItem("gz-demo-v2"))); } catch { cached = hydrate(null); }
    setDb(cached);
    const restoreSession = async () => {
      try {
        cachedBranch = await getCachedBranch();
        const { account } = await parseResponse(await fetch("/api/auth/session", { cache: "no-store" }), "Could not restore sign-in session.");
        if (!active) return;
        if (!account) {
          await clearCachedBranch();
          currentUserRef.current = null;
          setDb((current) => current && ({ ...current, user: null }));
          setOfflineMode(false);
          return;
        }
        if (account.role === "superadmin") {
          currentUserRef.current = account;
          setDb((current) => current && ({ ...current, user: account, platformReady: false }));
          return;
        }
        if (account.role === "customer") {
          const dashboard = await parseResponse(await fetch("/api/customer/dashboard", { cache: "no-store" }), "Could not load customer information.");
          if (active) {
            currentUserRef.current = account;
            setDb(customerView(dashboard, account));
          }
          return;
        }
        let requestStartedAt = Date.now();
        let response = await parseResponse(await fetch("/api/branch/data", { cache: "no-store" }), "Could not load branch data.");
        syncServerClock(response.serverTime, requestStartedAt);
        if (!response.initialized) {
          if (account.role !== "admin") throw new Error("Branch workspace is not initialized. Ask the branch admin to sign in.");
          requestStartedAt = Date.now();
          response = await parseResponse(await fetch("/api/branch/data", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: initialBranchPayload(cached, account) }),
          }), "Could not initialize branch data in MongoDB.");
          syncServerClock(response.serverTime, requestStartedAt);
        }
        if (!active) return;
        branchVersion.current = response.version || 0;
        branchReady.current = true;
        await persistBranchCache(response.data, account, branchVersion.current);
        await refreshQueue(account);
        localStorage.removeItem("gz-demo-v2");
        setOfflineMode(false);
        setBranchSyncError("");
        currentUserRef.current = account;
        setDb((current) => current && withBranchData(current, response.data, account));
        if (rebuildLocalBranchRef.current) await rebuildLocalBranchRef.current(response.data, account, branchVersion.current);
        if (syncQueuedCommandsRef.current) void syncQueuedCommandsRef.current(account, branchVersion.current);
      } catch (error) {
        if (!active) return;
        branchReady.current = false;
        const canUseCachedBranch = cachedBranch?.user
          && ["admin", "employee"].includes(cachedBranch.user.role)
          && (error instanceof TypeError || error.status === 503);
        if (canUseCachedBranch) {
          setOfflineMode(true);
          setBranchSyncError("");
          currentUserRef.current = cachedBranch.user;
          setDb((current) => current && withBranchData(current, cachedBranch.data, cachedBranch.user));
          await refreshQueue(cachedBranch.user);
          return;
        }
        setBranchSyncError(error.message || "Could not connect to MongoDB.");
        setDb((current) => current && ({ ...current, user: null }));
      } finally {
        if (active) setAuthReady(true);
      }
    };
    restoreSession();
    return () => { active = false; };
  }, [persistBranchCache, refreshQueue]);
  useEffect(() => {
    const role = db?.user?.role;
    if (!db || !branchReady.current || !["admin", "employee"].includes(role)) return;
    let active = true;
    let refreshing = false;
    const refresh = async () => {
      if (!active || branchSaving.current || outboxSyncing.current || refreshing || document.visibilityState === "hidden") return;
      refreshing = true;
      try {
        const requestStartedAt = Date.now();
        const response = await parseResponse(await fetch(`/api/branch/data?since=${branchVersion.current}`, { cache: "no-store" }), "Could not refresh branch data.");
        syncServerClock(response.serverTime, requestStartedAt);
        if (response.changed === false) return;
        if (!active || response.version <= branchVersion.current) return;
        branchVersion.current = response.version;
        const queued = await getBranchQueue(db.user.tenantId, db.user.id, db.user.role);
        if (queued.length) {
          await cacheBranch(response.data, db.user, branchVersion.current);
          if (rebuildLocalBranchRef.current) await rebuildLocalBranchRef.current(response.data, db.user, branchVersion.current);
          if (!queued.some((entry) => entry.status === "conflict") && syncQueuedCommandsRef.current) {
            void syncQueuedCommandsRef.current(db.user, branchVersion.current);
          }
          return;
        }
        await persistBranchCache(response.data, db.user, branchVersion.current);
        setDb((current) => current ? withBranchData(current, response.data, current.user) : current);
        setBranchSyncError("");
      } catch (error) {
        if (active) setBranchSyncError(error.message || "Could not refresh branch data.");
      } finally {
        refreshing = false;
      }
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setInterval(refresh, 1000);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [db, persistBranchCache]);
  const customerId = db?.user?.role === "customer" ? db.user.customerId : null;
  useEffect(() => {
    if (!customerId) return;
    let active = true;
    const refresh = async () => {
      try {
        const dashboard = await parseResponse(await fetch("/api/customer/dashboard", { cache: "no-store" }), "Could not refresh customer information.");
        if (!active) return;
        setDb((current) => current?.user?.role === "customer" && String(current.user.customerId) === String(customerId)
          ? customerView(dashboard, current.user)
          : current);
        setBranchSyncError("");
      } catch (error) {
        if (active) setBranchSyncError(error.message || "Could not refresh customer information.");
      }
    };
    const timer = setInterval(refresh, 7000);
    return () => { active = false; clearInterval(timer); };
  }, [customerId]);
  const applyPlatformData = useCallback((data) => {
    setDb((current) => current && ({
      ...current,
      ...data,
      accounts: current.accounts.filter((account) => account.role !== "admin" && account.role !== "superadmin"),
      platformReady: true,
    }));
  }, []);
  const loadPlatformData = useCallback(async (localState) => {
    const request = async (url, options) => {
      const response = await fetch(url, options);
      let result;
      try { result = await response.json(); } catch { throw new Error("The platform service returned an invalid response."); }
      if (!response.ok) throw new Error(result.error || "Could not load platform data.");
      return result;
    };
    let result = await request("/api/platform", { cache: "no-store" });
    if (!result.initialized) {
      const branchAdminAccounts = localState.branchAdminBootstrap?.length
        ? localState.branchAdminBootstrap
        : localState.accounts.filter((account) => account.role === "admin");
      result = await request("/api/platform/bootstrap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          data: {
            tenants: localState.tenants || [],
            plans: localState.plans || {},
            payments: localState.payments || [],
            resources: localState.resources || { mobileUrl: "", desktopUrl: "", videos: [] },
            platformAudit: localState.platformAudit || [],
          },
          adminAccounts: branchAdminAccounts,
        }),
      });
    }
    if (!result.initialized || !result.data) throw new Error("Platform data has not been initialized.");
    applyPlatformData(result.data);
    setPlatformError("");
    return result.data;
  }, [applyPlatformData]);
  const platformRole = db?.user?.role, platformUserId = db?.user?.id;
  useEffect(() => {
    if (platformRole !== "superadmin" || db?.platformReady) return;
    setPlatformLoading(true);
    setPlatformError("");
    loadPlatformData(db)
      .catch((error) => setPlatformError(error.message || "Could not load platform data."))
      .finally(() => setPlatformLoading(false));
  }, [platformRole, platformUserId, db?.platformReady, loadPlatformData]);
  useEffect(() => {
    if (!db || platformRole === "superadmin") return;
    let current = true;
    fetch("/api/public/resources", { cache: "no-store" })
      .then(async (response) => {
        let result;
        try { result = await response.json(); } catch { throw new Error("The public resources service returned an invalid response."); }
        if (!response.ok) throw new Error(result.error || "Could not load public resources.");
        if (current) {
          setDb((value) => value && ({ ...value, resources: result.resources }));
          setResourcesError("");
        }
      })
      .catch((error) => { if (current) setResourcesError(error.message || "Could not load public resources."); });
    return () => { current = false; };
  }, [Boolean(db), platformRole]);
  const say = useCallback((m) => {
    const message = queuedNotice.current ? "Saved on this device. Waiting to sync with MongoDB." : m;
    queuedNotice.current = false;
    setToast(message);
    setTimeout(() => setToast(""), 2400);
  }, []);
  const up = (fn) => setDb((d) => fn(structuredClone(d)));
  const changeOwnPassword = async (current, next) => {
    const isSuperadmin = db?.user?.role === "superadmin";
    const isBranchAccount = ["admin", "employee"].includes(db?.user?.role);
    if (!isSuperadmin && !isBranchAccount) return "This account cannot change its password here.";
    if (isSuperadmin || isBranchAccount) {
      try {
        const response = await fetch(isSuperadmin ? "/api/auth/superadmin/password" : "/api/branch/account/password", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ current, next }),
        });
        const result = await parseResponse(response, "Could not update the password.");
        if (typeof result.version === "number") branchVersion.current = result.version;
      } catch (error) {
        return error.message || "Could not update the password in MongoDB. Try again.";
      }
    }
    return null;
  };
  const setAccountPassword = async (accountId, next) => {
    const actor = db?.user, target = db?.accounts.find((x) => x.id === accountId);
    const allowed = actor?.role === "admin" && target?.role === "employee" && String(target.tenantId) === String(actor.tenantId);
    if (!allowed) return "You do not have permission to change this password.";
    try {
      const response = await fetch("/api/branch/employees/password", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: target.employeeId, password: next }),
      });
      const result = await parseResponse(response, "Could not reset the employee password.");
      if (typeof result.version === "number") branchVersion.current = result.version;
    } catch (error) {
      return error.message || "Could not save the employee password to MongoDB.";
    }
    return null;
  };
  const requestPlatformAction = async (action, payload) => {
    if (db?.user?.role !== "superadmin") return "Only a superadmin can update platform data.";
    try {
      const response = await fetch("/api/platform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload }),
      });
      let result;
      try { result = await response.json(); } catch { return "The platform service returned an invalid response."; }
      if (!response.ok) return result.error || "Could not save platform changes.";
      applyPlatformData(result.data);
      return null;
    } catch {
      return "Could not reach the platform service. Check MongoDB and try again.";
    }
  };
  const rebuildLocalBranch = async (serverData, account, version) => {
    let projected = withBranchData(db || hydrate(null), serverData, account);
    const entries = await getBranchQueue(account.tenantId, account.id, account.role);
    for (const entry of entries) {
      try {
        projected = applyOfflineCommand(projected, entry.action, entry.payload, account, entry.createdAt).data;
      } catch (error) {
        if (entry.status !== "conflict") {
          await updateQueuedCommand(entry.id, { status: "conflict", error: error.message || "This action no longer applies to the server data." });
        }
      }
    }
    const data = branchPayload(projected);
    await cacheActiveBranch(data, account, version);
    if (String(currentUserRef.current?.id) === String(account.id)
      && currentUserRef.current?.role === account.role
      && String(currentUserRef.current?.tenantId) === String(account.tenantId)) {
      setDb((current) => current ? withBranchData(current, data, current.user) : current);
    }
    await refreshQueue(account);
    return data;
  };
  rebuildLocalBranchRef.current = rebuildLocalBranch;
  const restoreConfirmedBranch = async (account) => {
    const current = await parseResponse(
      await fetch("/api/branch/data", { cache: "no-store" }),
      "Could not reload the branch after rejecting a station.",
    );
    if (!current.initialized) throw new Error("Branch workspace is not initialized.");
    branchVersion.current = current.version || 0;
    await persistBranchCache(current.data, account, branchVersion.current);
    await rebuildLocalBranch(current.data, account, branchVersion.current);
  };
  const syncQueuedCommands = async (account, startingVersion = branchVersion.current) => {
    if (!account || !["admin", "employee"].includes(account.role) || outboxSyncing.current || !navigator.onLine) return;
    const entries = await refreshQueue(account);
    if (!entries.length) return;
    outboxSyncing.current = true;
    setIsSyncing(true);
    let version = startingVersion;
    try {
      for (let index = 0; index < entries.length; index += 1) {
        const latest = await getBranchQueue(account.tenantId, account.id, account.role);
        const entry = latest.find((item) => item.id === entries[index].id);
        if (!entry) continue;
        if (entry.status === "conflict") {
          if (entry.error === STATION_LIMIT_REACHED_MESSAGE) {
            await removeQueuedCommand(entry.id);
            try {
              await restoreConfirmedBranch(account);
              setBranchSyncError("");
              say(STATION_LIMIT_REACHED_MESSAGE);
            } catch (error) {
              setBranchSyncError(error.message || "Could not restore the confirmed station list.");
            }
          }
          break;
        }
        try {
          const response = await fetch("/api/branch/commands", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: entry.action,
              payload: entry.payload,
              operationId: entry.operationId,
              offlineTimestamp: entry.createdAt,
              version: index === 0 ? entry.baseVersion : version,
            }),
          });
          const result = await parseResponse(response, "Could not sync this offline change.");
          if (String(currentUserRef.current?.id) !== String(account.id)
            || currentUserRef.current?.role !== account.role
            || String(currentUserRef.current?.tenantId) !== String(account.tenantId)) return;
          version = result.version || version;
          branchVersion.current = version;
          await acknowledgeBranchCommand(result.data, account, version, entry.id);
          await rebuildLocalBranch(result.data, account, version);
          setBranchSyncError("");
        } catch (error) {
          if (entry.action === "station.create" && error.status === 403 && error.message === STATION_LIMIT_REACHED_MESSAGE) {
            await removeQueuedCommand(entry.id);
            try {
              await restoreConfirmedBranch(account);
              setBranchSyncError("");
              say(STATION_LIMIT_REACHED_MESSAGE);
            } catch (refreshError) {
              setBranchSyncError(refreshError.message || STATION_LIMIT_REACHED_MESSAGE);
            }
            break;
          }
          if (error.status && error.status < 500) {
            await updateQueuedCommand(entry.id, { status: "conflict", error: error.message || "The server rejected this change." });
            if (error.status === 409) {
              try {
                const current = await parseResponse(await fetch("/api/branch/data", { cache: "no-store" }), "Could not reload branch data after a conflict.");
                if (current.initialized) {
                  version = current.version || version;
                  branchVersion.current = version;
                  await cacheBranch(current.data, account, version);
                  await rebuildLocalBranch(current.data, account, version);
                }
              } catch (refreshError) {
                setBranchSyncError(refreshError.message || error.message || "Could not reload the branch after a sync conflict.");
                break;
              }
            }
          }
          setBranchSyncError(error.message || "Could not sync offline changes.");
          if (error instanceof TypeError || !error.status || error.status >= 500) setOfflineMode(!navigator.onLine);
          break;
        }
      }
    } finally {
      outboxSyncing.current = false;
      setIsSyncing(false);
      await refreshQueue(account);
    }
  };
  syncQueuedCommandsRef.current = syncQueuedCommands;
  const enqueueOfflineCommand = async (action, payload, account) => {
    if (action === "employee.create") {
      setBranchSyncError("Create employee accounts while online; employee passwords are not stored in the offline queue.");
      return false;
    }
    const createdAt = Date.now();
    const preparedPayload = prepareOfflinePayload(action, payload);
    let projected;
    try {
      projected = applyOfflineCommand(db, action, preparedPayload, account, createdAt);
    } catch (error) {
      setBranchSyncError(error.message || "This action cannot be performed offline.");
      return action === "station.create" ? error.message || "Could not add station." : false;
    }
    const operationId = crypto.randomUUID();
    await queueAndCacheBranch({
      operationId,
      tenantId: String(account.tenantId),
      actorId: String(account.id),
      role: account.role,
      baseVersion: branchVersion.current,
      action,
      payload: preparedPayload,
      createdAt,
    }, branchPayload(projected.data), account, branchVersion.current);
    setDb((current) => current && String(current.user?.id) === String(account.id)
      ? withBranchData(current, branchPayload(projected.data), current.user)
      : current);
    await refreshQueue(account);
    queuedNotice.current = true;
    setBranchSyncError("");
    return projected.result && typeof projected.result === "object"
      ? { ...projected.result, queued: true }
      : { queued: true };
  };
  const runBranchCommand = async (action, payload) => {
    if (branchSaving.current) {
      setBranchSyncError("Wait for the current branch change to finish.");
      return false;
    }
    if (action === "station.power" && (!navigator.onLine || offlineMode || !branchReady.current)) {
      setBranchSyncError("Station power control needs an online connection.");
      return false;
    }
    if (!["admin", "employee"].includes(db?.user?.role)) {
      setBranchSyncError("Sign in to a branch account before changing its data.");
      return false;
    }
    if (!navigator.onLine || offlineMode || !branchReady.current) {
      if (!offlineMode && !branchReady.current) {
        setBranchSyncError("Branch sign-in is required before offline changes can be queued.");
        return false;
      }
      setOfflineMode(true);
      branchSaving.current = true;
      try {
        return await enqueueOfflineCommand(action, payload, db.user);
      } finally {
        branchSaving.current = false;
      }
    }
    branchSaving.current = true;
    let queuedEntryId;
    const operationId = crypto.randomUUID();
    const createdAt = Date.now();
    const preparedPayload = action === "employee.create" ? structuredClone(payload) : prepareOfflinePayload(action, payload);
    try {
      const currentQueue = await refreshQueue(db.user);
      if (action === "station.create") {
        const rejectedStation = currentQueue.find((entry) => entry.status === "conflict"
          && entry.error === STATION_LIMIT_REACHED_MESSAGE);
        if (rejectedStation) {
          await removeQueuedCommand(rejectedStation.id);
          await refreshQueue(db.user);
          try {
            await restoreConfirmedBranch(db.user);
            setBranchSyncError("");
          } catch (error) {
            setBranchSyncError(error.message || "Could not restore the confirmed station list.");
          }
          return STATION_LIMIT_REACHED_MESSAGE;
        }
      }
      if (currentQueue.some((entry) => entry.status === "conflict")) {
        setBranchSyncError("Review or discard the conflicting offline change before making more changes.");
        return false;
      }
      if (currentQueue.length) {
        await syncQueuedCommands(db.user, branchVersion.current);
        const remaining = await refreshQueue(db.user);
        if (remaining.length) {
          setBranchSyncError("Pending offline changes must sync before making another change.");
          return false;
        }
      }
      if (action !== "employee.create" && action !== "station.power") {
        queuedEntryId = await queueBranchCommand({
          operationId,
          tenantId: String(db.user.tenantId),
          actorId: String(db.user.id),
          role: db.user.role,
          baseVersion: branchVersion.current,
          action,
          payload: preparedPayload,
          createdAt,
        });
      }
      const requestStartedAt = Date.now();
      const response = await fetch("/api/branch/commands", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, payload: preparedPayload, version: branchVersion.current, operationId }),
      });
      const result = await parseResponse(response, "Could not save this change to MongoDB.");
      if (String(currentUserRef.current?.id) !== String(db.user.id)
        || currentUserRef.current?.role !== db.user.role
        || String(currentUserRef.current?.tenantId) !== String(db.user.tenantId)) return false;
      syncServerClock(result.serverTime, requestStartedAt);
      branchVersion.current = result.version || branchVersion.current;
      await cacheBranch(result.data, db.user, branchVersion.current);
      if (queuedEntryId) await removeQueuedCommand(queuedEntryId);
      await refreshQueue(db.user);
      setBranchSyncError("");
      setDb((current) => current ? withBranchData(current, result.data, current.user) : current);
      return result.result && Object.keys(result.result).length ? result.result : true;
    } catch (error) {
      if (action === "station.create" && error.status === 403 && error.message === STATION_LIMIT_REACHED_MESSAGE) {
        if (queuedEntryId) await removeQueuedCommand(queuedEntryId);
        await refreshQueue(db.user);
        try {
          await restoreConfirmedBranch(db.user);
          setBranchSyncError("");
        } catch (refreshError) {
          setBranchSyncError(refreshError.message || STATION_LIMIT_REACHED_MESSAGE);
        }
        return STATION_LIMIT_REACHED_MESSAGE;
      }
      if (queuedEntryId) {
        if (error.status && error.status < 500) {
          await updateQueuedCommand(queuedEntryId, { status: "conflict", error: error.message || "The server rejected this change." });
        }
        await refreshQueue(db.user);
      }
      if ((error instanceof TypeError || error.status >= 500) && queuedEntryId) {
        try {
          const projected = applyOfflineCommand(db, action, preparedPayload, db.user, createdAt);
          await cacheBranch(branchPayload(projected.data), db.user, branchVersion.current);
          setDb((current) => current && String(current.user?.id) === String(db.user.id)
            ? withBranchData(current, branchPayload(projected.data), current.user)
            : current);
          setOfflineMode(true);
          queuedNotice.current = true;
          setBranchSyncError("");
          return projected.result && typeof projected.result === "object"
            ? { ...projected.result, queued: true }
            : { queued: true };
        } catch (offlineError) {
          await updateQueuedCommand(queuedEntryId, { status: "conflict", error: offlineError.message || "Could not apply this action locally." });
          await refreshQueue(db.user);
          setBranchSyncError(offlineError.message || "This action could not be applied to the offline workspace.");
          return false;
        }
      }
      if (error instanceof TypeError && action === "employee.create") {
        setBranchSyncError("Employee account creation needs an online connection and was not saved locally. Try again when reconnected.");
        return false;
      }
      setBranchSyncError(error.message || "Could not save this change to MongoDB.");
      return false;
    } finally {
      branchSaving.current = false;
    }
  };
  const hasPendingOfflineCommands = offlineQueue.some((entry) => entry.status === "pending");
  useEffect(() => {
    const account = db?.user;
    if (!account || !["admin", "employee"].includes(account.role) || (!offlineMode && !hasPendingOfflineCommands)) return;
    let active = true;
    const reconnect = async () => {
      if (!navigator.onLine || outboxSyncing.current) return;
      try {
        const { account: serverAccount } = await parseResponse(
          await fetch("/api/auth/session", { cache: "no-store" }),
          "Could not verify the branch sign-in session.",
        );
        if (!serverAccount || String(serverAccount.id) !== String(account.id)
          || serverAccount.role !== account.role || String(serverAccount.tenantId) !== String(account.tenantId)) {
          setBranchSyncError("Sign in again online with the same branch account before syncing local changes.");
          return;
        }
        const response = await parseResponse(
          await fetch("/api/branch/data", { cache: "no-store" }),
          "Could not reload branch data before syncing.",
        );
        if (!response.initialized) throw new Error("Branch workspace is not initialized.");
        if (!active) return;
        branchVersion.current = response.version || 0;
        branchReady.current = true;
        await persistBranchCache(response.data, serverAccount, branchVersion.current);
        if (rebuildLocalBranchRef.current) {
          await rebuildLocalBranchRef.current(response.data, serverAccount, branchVersion.current);
        } else {
          setDb((current) => current ? withBranchData(current, response.data, serverAccount) : current);
        }
        setOfflineMode(false);
        setBranchSyncError("");
        await syncQueuedCommands(serverAccount, branchVersion.current);
      } catch (error) {
        if (!active) return;
        if (error instanceof TypeError || error.status === 503) setOfflineMode(true);
        setBranchSyncError(error.message || "Could not reconnect to the branch service.");
      }
    };
    void reconnect();
    const timer = setInterval(() => { void reconnect(); }, 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [db?.user?.id, db?.user?.role, db?.user?.tenantId, offlineMode, networkOnline, hasPendingOfflineCommands, persistBranchCache]);

  const api = {
    db, say, changeOwnPassword, setAccountPassword,
    platformLoading, platformError, resourcesError, branchSyncError, authReady,
    login: async (account) => {
      if (account.role === "superadmin") {
        setPlatformLoading(true);
        setPlatformError("");
        try {
          await loadPlatformData(db);
        } catch (error) {
          setPlatformError(error.message || "Could not load platform data.");
          throw error;
        } finally {
          setPlatformLoading(false);
        }
        up((data) => { data.user = account; return data; });
      } else if (account.role === "customer") {
        const dashboard = await parseResponse(await fetch("/api/customer/dashboard", { cache: "no-store" }), "Could not load customer information.");
        currentUserRef.current = account;
        setDb(customerView(dashboard, account));
      } else {
        let response = await parseResponse(await fetch("/api/branch/data", { cache: "no-store" }), "Could not load branch data.");
        if (!response.initialized) {
          if (account.role !== "admin") throw new Error("Branch workspace is not initialized. Ask the branch admin to sign in.");
          response = await parseResponse(await fetch("/api/branch/data", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ data: initialBranchPayload(db, account) }),
          }), "Could not initialize branch data in MongoDB.");
        }
        branchVersion.current = response.version || 0;
        branchReady.current = true;
        currentUserRef.current = account;
        await persistBranchCache(response.data, account, branchVersion.current);
        await refreshQueue(account);
        localStorage.removeItem("gz-demo-v2");
        setOfflineMode(false);
        setBranchSyncError("");
        setDb((current) => current && withBranchData(current, response.data, account));
        if (rebuildLocalBranchRef.current) await rebuildLocalBranchRef.current(response.data, account, branchVersion.current);
        if (syncQueuedCommandsRef.current) void syncQueuedCommandsRef.current(account, branchVersion.current);
      }
      setAuthReady(true);
    },
    logout: async () => {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      if (!response.ok) throw new Error("The sign-in session could not be cleared.");
      branchReady.current = false;
      currentUserRef.current = null;
      await clearCachedBranch();
      setOfflineMode(false);
      up((data) => { data.user = null; return data; });
    },
    offlineMode,
    networkOnline,
    offlineQueue,
    isSyncing,
    syncOfflineChanges: async () => {
      const account = db?.user;
      if (!account || !networkOnline || offlineMode || outboxSyncing.current) return false;
      try {
        await syncQueuedCommands(account, branchVersion.current);
        return true;
      } catch (error) {
        setBranchSyncError(error.message || "Could not sync offline changes.");
        return false;
      }
    },
    discardOfflineCommand: async (id) => {
      const account = db?.user;
      try {
        await removeQueuedCommand(id);
        const server = await getServerBranch();
        if (server && account && rebuildLocalBranchRef.current) {
          await rebuildLocalBranchRef.current(server.data, account, server.version);
        } else if (navigator.onLine && account) {
          const response = await parseResponse(await fetch("/api/branch/data", { cache: "no-store" }), "Could not reload branch data after discarding a change.");
          if (!response.initialized) throw new Error("Branch workspace is not initialized.");
          branchVersion.current = response.version || 0;
          await persistBranchCache(response.data, account, branchVersion.current);
          if (rebuildLocalBranchRef.current) await rebuildLocalBranchRef.current(response.data, account, branchVersion.current);
        } else {
          throw new Error("The confirmed branch snapshot is missing. Reconnect before discarding this change.");
        }
      } catch (error) {
        setBranchSyncError(error.message || "Could not discard the offline change.");
      }
    },
    retryOfflineCommand: async (id) => {
      if (!navigator.onLine || !branchReady.current) return false;
      await updateQueuedCommand(id, { status: "pending", error: "", baseVersion: branchVersion.current });
      await refreshQueue(db?.user);
      if (syncQueuedCommandsRef.current) await syncQueuedCommandsRef.current(db?.user, branchVersion.current);
      return true;
    },
    topUp: (customerId, amount, method, ref) => runBranchCommand("wallet.topup", { customerId, amount, method, ref }),
    sellPackage: (customerId, pkg, method, ref = "") => runBranchCommand("package.sell", { customerId, packageId: pkg.id, method, ref }),
    createPackage: (form) => runBranchCommand("package.create", form),
    updatePackage: (packageId, patch) => runBranchCommand("package.update", { packageId, patch }),
    togglePackage: (packageId) => runBranchCommand("package.toggle", { packageId }),
    deletePackage: (packageId) => runBranchCommand("package.delete", { packageId }),
    addCustomer: (name, phone) => runBranchCommand("customer.create", { name, phone }),
    renewMembership: (customerId) => runBranchCommand("customer.membership.renew", { customerId }),
    updateCustomer: (customerId, name, phone) => runBranchCommand("customer.update", { customerId, name, phone }),
    deleteCustomer: (customerId) => runBranchCommand("customer.delete", { customerId }),
    addExpense: (category, description, amount) => runBranchCommand("expense.create", { category, description, amount }),
    repayCustomerCredit: (creditId, amount, method, ref = "") => runBranchCommand("credit.repay", { creditId, amount, method, ref }),
    addEquipment: (name, category, total) => runBranchCommand("inventory.equipment.create", { name, category, total }),
    adjustEquipmentRepair: (name, delta) => runBranchCommand("inventory.equipment.repair", { name, delta }),
    addGame: (title, genre, rating, players, consoles) => runBranchCommand("inventory.game.create", { title, genre, rating, players, consoles }),
    updateGameOffer: (title, offerRates) => runBranchCommand("inventory.game.offer.update", { title, offerRates }),
    addCafeStock: (name, quantity, min, price) => runBranchCommand("cafe.stock.create", { name, quantity, min, price }),
    adjustCafeStock: (name, delta) => runBranchCommand("cafe.stock.adjust", { name, delta }),
    placeCafeOrder: (items, customerId, method, ref) => runBranchCommand("cafe.order.create", { items, customerId, method, ref }),
    start: (stationId, customerId, game, players, billingMode = "wallet", rateUnit = "minute") => runBranchCommand("session.start", { stationId, customerId, game, players, billingMode, rateUnit }),
    pause: (stationId) => runBranchCommand("session.pause", { stationId }),
    move: (fromStationId, toStationId) => runBranchCommand("session.move", { fromStationId, toStationId }),
    editActiveCustomer: (stationId, customerId) => runBranchCommand("session.customer.update", { stationId, customerId }),
    end: (stationId) => runBranchCommand("session.end", { stationId }),
    checkoutSession: (sessionId, method, ref, deferToCredit = false, walletAmount, paymentAmount, planAmount = 0) => runBranchCommand("session.checkout", { sessionId, method, ref, deferToCredit, walletAmount, paymentAmount, planAmount }),
    requestRefund: (customerId, amount, why) => runBranchCommand("refund.request", { customerId, amount, why }),
    decideRefund: (refundId, status) => runBranchCommand("refund.decide", { refundId, status }),
    closeShift: (openingFloat, counted, shiftName = "") => runBranchCommand("shift.close", { openingFloat, counted, shiftName }),
    handoverCash: (entryIds) => runBranchCommand("cash.handover", { entryIds }),
    addStation: (name, room, model, rates) => runBranchCommand("station.create", { name, room, model, rates }),
    setStation: (stationId, patch) => runBranchCommand("station.update", { stationId, patch }),
    setStationPower: (stationId, on) => runBranchCommand("station.power", { stationId, on }),
    deleteStation: (stationId) => runBranchCommand("station.delete", { stationId }),
    createEmployee: (form) => runBranchCommand("employee.create", form),
    createShift: (name, username) => runBranchCommand("shift.profile.create", { name, username }),
    assignEmployeeShift: (employeeId, shiftId) => runBranchCommand("employee.shift.assign", { employeeId, shiftId }),
    setEmployeeSalary: (employeeId, amount, effectiveMonth) => runBranchCommand("employee.salary.set", { employeeId, amount, effectiveMonth }),
    recordSalaryAdvance: (employeeId, amount, month, method, ref, note) => runBranchCommand("payroll.advance.create", { employeeId, amount, month, method, ref, note }),
    payEmployeeSalary: (employeeId, amount, month, method, ref, note) => runBranchCommand("payroll.salary.pay", { employeeId, amount, month, method, ref, note }),
    toggleEmployee: (employeeId) => runBranchCommand("employee.toggle", { employeeId }),
    createTenant: (form) => requestPlatformAction("tenant.create", form),
    toggleTenant: (id) => requestPlatformAction("tenant.toggle", { tenantId: id }),
    setTenantPlan: (id, plan) => requestPlatformAction("tenant.plan", { tenantId: id, plan }),
    setTenantStationLimit: (id, stationLimit) => requestPlatformAction("tenant.stationLimit", { tenantId: id, stationLimit }),
    setBranchAdminPassword: (tenantId, password) => requestPlatformAction("tenant.adminPassword", { tenantId, password }),
    deleteTenant: (tenantId) => requestPlatformAction("tenant.delete", { tenantId: String(tenantId) }),
    recordPayment: (tenantId, _amount, method, ref) => requestPlatformAction("payment.record", { tenantId, method, ref }),
    updatePayment: (paymentId, patch) => requestPlatformAction("payment.update", { paymentId: String(paymentId), ...patch }),
    deletePayment: (paymentId) => requestPlatformAction("payment.delete", { paymentId: String(paymentId) }),
    createPlan: (plan) => requestPlatformAction("plan.create", plan),
    setPlanPrice: (plan, patch) => requestPlatformAction("plan.update", { name: plan, patch }),
    deletePlan: (name) => requestPlatformAction("plan.delete", { name }),
    updatePublicDownloads: (mobileUrl, desktopUrl) => {
      if (db?.user?.role !== "superadmin") return Promise.resolve("Only a superadmin can update public downloads.");
      if ([mobileUrl, desktopUrl].some((url) => url && !isSecureWebUrl(url.trim()))) return Promise.resolve("Download links must be valid HTTPS URLs.");
      return requestPlatformAction("resources.downloads", { mobileUrl: mobileUrl.trim(), desktopUrl: desktopUrl.trim() });
    },
    saveDemoVideo: (id, title, url) => {
      const cleanTitle = title.trim(), cleanUrl = url.trim();
      if (db?.user?.role !== "superadmin") return Promise.resolve("Only a superadmin can manage demo videos.");
      if (!cleanTitle || cleanTitle.length > 100) return Promise.resolve("Enter a video title of 1–100 characters.");
      if (!getDemoVideoSource(cleanUrl)) return Promise.resolve("Use a secure YouTube, Vimeo, or direct MP4, WebM, or Ogg video URL.");
      return requestPlatformAction("resources.video.save", { id, title: cleanTitle, url: cleanUrl });
    },
    deleteDemoVideo: (id) => requestPlatformAction("resources.video.delete", { id }),
  };
  return <Ctx.Provider value={api}>{children}{toast && <div className="toast" role="status">{toast}</div>}</Ctx.Provider>;
}
