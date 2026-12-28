import bcrypt from "bcryptjs";
import { AUDIT, EMP, EQUIP0, GAMES_LIB, PKG0, REF0, STOCK0 } from "@/lib/data";
import { DAY } from "@/lib/billing";
import BranchData from "@/lib/models/BranchData";
import PlatformData from "@/lib/models/PlatformData";
import { connectToDatabase } from "@/lib/mongodb";

const DEMO_TENANT_ID = "demo-tenant";
const DEMO_TENANT_NAME = "Gaming Zone Demo";
const DEFAULT_PLANS = {
  Basic: { price: 8000, stations: 8, employees: 5 },
  Pro: { price: 15000, stations: 30, employees: 20 },
};

const demoSettings = () => ({
  adminUsername: process.env.DEMO_ADMIN_USERNAME?.trim().toLowerCase(),
  adminPassword: process.env.DEMO_ADMIN_PASSWORD,
  employeeUsername: process.env.DEMO_EMPLOYEE_USERNAME?.trim().toLowerCase(),
  employeePassword: process.env.DEMO_EMPLOYEE_PASSWORD,
});

const seedEnabled = () => process.env.DEMO_SEED_ENABLED === "true"
  || (process.env.NODE_ENV !== "production" && process.env.DEMO_SEED_ENABLED !== "false");

const matchesCredentials = (username, password, expectedUsername, expectedPassword) => (
  !!expectedUsername && !!expectedPassword
  && username === expectedUsername && password === expectedPassword
);

async function buildDemoBranchData(employeeUsername, employeePassword) {
  const now = Date.now();
  const customerSeeds = [
    { id: 0, name: "Ali Raza", phone: "0300-1234567", balance: 1200 },
    { id: 1, name: "Hamza Khan", phone: "0321-7654321", balance: 240 },
    { id: 2, name: "Sara Malik", phone: "0333-4455667", balance: 2500 },
    { id: 3, name: "Bilal Ahmed", phone: "0345-9988776", balance: 80 },
    { id: 4, name: "Usman Tariq", phone: "0312-5550199", balance: 600 },
  ];
  const customers = await Promise.all(customerSeeds.map(async (customer) => {
    const username = customer.phone.replace(/\D/g, "");
    return {
      ...customer,
      username,
      passwordHash: await bcrypt.hash(username.slice(-4), 12),
      ...(customer.id === 2 ? { membershipExpiresAt: now + 30 * DAY } : {}),
    };
  }));
  const employee = EMP[0];
  const employeeAccount = {
    id: `${DEMO_TENANT_ID}-employee-account`,
    username: employeeUsername,
    role: "employee",
    name: employee.name,
    tenantId: DEMO_TENANT_ID,
    employeeId: employee.id,
    active: true,
    passwordHash: await bcrypt.hash(employeePassword, 12),
  };
  const act = (customerId, game, players, rate, minutes) => ({
    customerId,
    game,
    players,
    rate,
    by: employee.name,
    t0: now - minutes * 60000,
    pausedMs: 0,
    pausedAt: 0,
  });
  const history = [
    [0, "EA FC 26", "PS5-04", 45, 225, 40],
    [2, "Spider-Man 2", "PS5-07", 90, 675, 95],
    [1, "UFC 5", "PS5-02", 30, 150, 150],
    [4, "Tekken 8", "PS5-05", 60, 300, 210],
    [3, "God of War Ragnarök", "PS5-03", 75, 375, 260],
    [2, "Gran Turismo 7", "PS5-08", 120, 900, 330],
  ].map(([customerId, game, station, minutes, amount, age], index) => ({
    id: `DEMO-S${index + 1}`,
    customerId,
    game,
    station,
    minutes,
    amount,
    paid: amount,
    due: 0,
    payments: [],
    by: employee.name,
    t: now - age * 60000,
  }));
  const topups = [
    [1, 20, 0, 1000, "Cash"],
    [2, 95, 2, 2000, "Easypaisa"],
    [3, 210, 4, 1000, "JazzCash"],
    [4, 300, 3, 500, "Cash"],
  ].map(([id, age, customerId, amount, method]) => ({
    id: `DEMO-L${id}`,
    no: `R-DEMO-${id}`,
    t: now - age * 60000,
    customerId,
    type: "topup",
    amount,
    method,
    ref: "",
    by: employee.name,
  }));
  const cafeOrders = [
    {
      id: "DEMO-CAFE-001",
      customerId: 0,
      items: [
        { name: "Cold drink 345ml", quantity: 2, price: 100 },
        { name: "Chips (medium)", quantity: 1, price: 120 },
      ],
      total: 320,
      method: "Cash",
      ref: "",
      by: employee.name,
      t: now - 55 * 60000,
    },
    {
      id: "DEMO-CAFE-002",
      customerId: null,
      items: [
        { name: "Water bottle", quantity: 1, price: 60 },
        { name: "Chocolate bar", quantity: 2, price: 90 },
      ],
      total: 240,
      method: "Easypaisa",
      ref: "DEMO-EP-2041",
      by: employee.name,
      t: now - 35 * 60000,
    },
  ];
  const cafeStock = STOCK0.map((stock) => {
    const sold = cafeOrders.flatMap((order) => order.items)
      .filter((item) => item.name === stock.n)
      .reduce((quantity, item) => quantity + item.quantity, 0);
    return { ...stock, q: stock.q - sold };
  });
  const creditId = "DEMO-CREDIT-001";
  const sourceSessionId = "DEMO-S7";
  const creditPayment = { amount: 300, method: "Cash", ref: "", t: now - 45 * 60000, by: employee.name };
  const loanSession = {
    id: sourceSessionId,
    customerId: 3,
    game: "EA FC 26",
    station: "PS5-04",
    minutes: 80,
    amount: 800,
    paid: 300,
    due: 500,
    payments: [{ ...creditPayment }],
    creditId,
    billingMode: "wallet",
    by: employee.name,
    t: now - 2 * 3600000,
  };
  const customerCredit = {
    id: creditId,
    customerId: 3,
    description: "PS5-04 · EA FC 26",
    amount: 800,
    paid: creditPayment.amount,
    t: now - 2 * 3600000,
    by: employee.name,
    payments: [{ ...creditPayment }],
    sourceSessionId,
  };
  const cafeLedger = cafeOrders.map((order) => ({
    id: `${order.id}-LEDGER`,
    no: "",
    t: order.t,
    customerId: order.customerId,
    type: "cafe_order",
    amount: order.total,
    method: order.method,
    ref: order.ref,
    orderId: order.id,
    by: order.by,
  }));
  const creditLedger = {
    id: `${creditId}-PAYMENT`,
    no: "",
    t: creditPayment.t,
    customerId: customerCredit.customerId,
    type: "credit_payment",
    amount: creditPayment.amount,
    method: creditPayment.method,
    ref: creditPayment.ref,
    creditId,
    by: creditPayment.by,
  };
  const customerIds = { "Bilal Ahmed": 3, "Hamza Khan": 1, "Sara Malik": 2 };

  return {
    customers,
    stations: [
      { id: 1, name: "PS5-01", room: "Main hall", model: "PS5 Slim", plan: "Standard", active: act(0, "EA FC 26", 2, 300, 38), status: "ok" },
      { id: 2, name: "PS5-02", room: "Main hall", model: "PS5 Slim", plan: "Standard", active: null, status: "ok" },
      { id: 3, name: "PS5-03", room: "Main hall", model: "PS5 Slim", plan: "Standard", active: act(1, "Tekken 8", 2, 300, 17), status: "ok" },
      { id: 4, name: "PS5-04", room: "Main hall", model: "PS5 Slim", plan: "Standard", active: null, status: "ok" },
      { id: 5, name: "PS5-05", room: "Lounge", model: "PS5 Pro", plan: "Peak", active: null, status: "ok" },
      { id: 6, name: "PS5-06", room: "Lounge", model: "PS5 Pro", plan: "Peak", active: null, status: "ok" },
      { id: 7, name: "PS5-07", room: "VIP room", model: "PS5 Pro", plan: "VIP room", active: null, status: "ok" },
      { id: 8, name: "PS5-08", room: "VIP room", model: "PS5 Pro", plan: "VIP room", active: null, status: "maintenance" },
    ],
    sessions: [loanSession, ...history],
    ledger: [...topups, ...cafeLedger, creditLedger].sort((a, b) => b.t - a.t),
    employees: EMP.map((entry) => ({ ...entry, tenantId: DEMO_TENANT_ID })),
    accounts: [employeeAccount],
    equipment: EQUIP0.map((item) => ({ ...item })),
    gamesLibrary: GAMES_LIB.map((game) => ({ ...game })),
    packages: PKG0.map((pack) => ({ ...pack })),
    cafeStock,
    cafeOrders,
    refunds: REF0.map((refund) => ({
      id: refund.id,
      customerId: customerIds[refund.who] ?? null,
      amt: refund.amt,
      why: refund.why,
      by: refund.by,
      st: refund.st,
      t: refund.t,
    })),
    shifts: [
      { id: 1, by: "Zain Abbas", shiftName: "Evening", t: now - 14 * 3600000, expected: 5400, counted: 5400 },
      { id: 2, by: employee.name, shiftName: "Morning", t: now - 26 * 3600000, expected: 4200, counted: 4150 },
    ],
    shiftProfiles: [
      { id: "shift-morning", name: "Morning", username: "morning", on: true },
      { id: "shift-evening", name: "Evening", username: "evening", on: true },
      { id: "shift-night", name: "Night", username: "night", on: true },
    ],
    cashHandovers: [],
    payroll: [],
    audit: [
      ["Cafe order", employee.name, "Ali Raza · Rs 320 (Cash)", cafeOrders[0].t],
      ["Cafe order", employee.name, "Walk-in · Rs 240 (Easypaisa)", cafeOrders[1].t],
      ["Customer credit repayment", employee.name, "Bilal Ahmed · Rs 300 (Cash)", creditPayment.t],
      ...AUDIT.map((entry) => [...entry]),
    ],
    expenses: [
      { id: "DEMO-EXP-001", category: "Supplies", description: "Cafe cups and napkins", amount: 450, t: now - 90 * 60000, by: employee.name, recordedRole: "employee" },
      { id: "DEMO-EXP-002", category: "Utilities", description: "Gaming floor electricity", amount: 2200, t: now - 3 * 3600000, by: "Demo Admin", recordedRole: "admin" },
    ],
    customerCredits: [customerCredit],
  };
}

async function ensureDemoPlatform(settings) {
  for (let attempt = 0; attempt < 4; attempt++) {
    let platform = await PlatformData.findOne({ key: "primary" });
    if (!platform) {
      const now = Date.now();
      const adminPasswordHash = await bcrypt.hash(settings.adminPassword, 12);
      const data = {
        tenants: [{
          id: DEMO_TENANT_ID,
          name: DEMO_TENANT_NAME,
          owner: "Demo Admin",
          plan: "Basic",
          status: "Trial",
          renewsAt: now + 365 * DAY,
          on: true,
        }],
        plans: { ...DEFAULT_PLANS },
        payments: [],
        resources: { mobileUrl: "", desktopUrl: "", videos: [] },
        platformAudit: [],
        branchAdmins: [{
          id: `${DEMO_TENANT_ID}-admin`,
          tenantId: DEMO_TENANT_ID,
          username: settings.adminUsername,
          passwordHash: adminPasswordHash,
          name: "Demo Admin",
          active: true,
        }],
      };
      try {
        await PlatformData.create({ key: "primary", data });
        return true;
      } catch (error) {
        if (error?.code === 11000) continue;
        throw error;
      }
    }

    const data = platform.data;
    let changed = false;
    if (!Array.isArray(data.tenants)) { data.tenants = []; changed = true; }
    if (!Array.isArray(data.branchAdmins)) { data.branchAdmins = []; changed = true; }
    if (!data.plans || typeof data.plans !== "object" || Array.isArray(data.plans) || !Object.keys(data.plans).length) {
      data.plans = { ...DEFAULT_PLANS };
      changed = true;
    }
    if (!Array.isArray(data.payments)) { data.payments = []; changed = true; }
    if (!data.resources) { data.resources = { mobileUrl: "", desktopUrl: "", videos: [] }; changed = true; }
    if (!Array.isArray(data.platformAudit)) { data.platformAudit = []; changed = true; }

    const tenant = data.tenants.find((entry) => String(entry.id) === DEMO_TENANT_ID);
    const admin = data.branchAdmins.find((entry) => entry.username === settings.adminUsername);
    if (!tenant && admin) return false;
    if (admin && String(admin.tenantId) !== DEMO_TENANT_ID) return false;
    if (!tenant && data.tenants.some((entry) => typeof entry.name === "string"
      && entry.name.toLowerCase() === DEMO_TENANT_NAME.toLowerCase())) return false;

    if (!tenant) {
      const plan = data.plans.Basic ? "Basic" : Object.keys(data.plans)[0];
      data.tenants.push({
        id: DEMO_TENANT_ID,
        name: DEMO_TENANT_NAME,
        owner: "Demo Admin",
        plan,
        status: "Trial",
        renewsAt: Date.now() + 365 * DAY,
        on: true,
      });
      changed = true;
    }
    if (!admin) {
      const adminPasswordHash = await bcrypt.hash(settings.adminPassword, 12);
      data.branchAdmins.push({
        id: `${DEMO_TENANT_ID}-admin`,
        tenantId: DEMO_TENANT_ID,
        username: settings.adminUsername,
        passwordHash: adminPasswordHash,
        name: "Demo Admin",
        active: true,
      });
      changed = true;
    }
    if (!changed) return true;
    try {
      platform.markModified("data");
      await platform.save();
      return true;
    } catch (error) {
      if (error?.name === "VersionError") continue;
      throw error;
    }
  }
  throw new Error("Could not initialize the demo tenant after concurrent updates.");
}

async function ensureDemoBranchData(settings) {
  const existing = await BranchData.findOne({ tenantId: DEMO_TENANT_ID });
  if (existing) return true;
  const employeeUsernameExists = await BranchData.findOne({
    tenantId: { $ne: DEMO_TENANT_ID },
    $or: [
      { "data.accounts.username": settings.employeeUsername },
      { "data.customers.username": settings.employeeUsername },
    ],
  }).select("tenantId").lean();
  if (employeeUsernameExists) return false;

  const data = await buildDemoBranchData(settings.employeeUsername, settings.employeePassword);
  try {
    await BranchData.create({ tenantId: DEMO_TENANT_ID, data });
    return true;
  } catch (error) {
    if (error?.code !== 11000) throw error;
    return Boolean(await BranchData.findOne({ tenantId: DEMO_TENANT_ID }));
  }
}

export async function seedDemoTenantForLogin(username, password) {
  if (!seedEnabled()) return;
  const settings = demoSettings();
  const cleanUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
  const isDemoLogin = matchesCredentials(cleanUsername, password, settings.adminUsername, settings.adminPassword)
    || matchesCredentials(cleanUsername, password, settings.employeeUsername, settings.employeePassword);
  if (!isDemoLogin) return;
  if (!settings.adminUsername || !settings.adminPassword || settings.adminPassword.length < 8
    || !settings.employeeUsername || !settings.employeePassword || settings.employeePassword.length < 8
    || settings.adminUsername.length > 64 || settings.employeeUsername.length > 64
    || settings.adminUsername === settings.employeeUsername) {
    throw new Error("Configure distinct demo admin and employee usernames (up to 64 characters) with passwords of at least 8 characters.");
  }

  await connectToDatabase();
  const alreadySeeded = await PlatformData.exists({ key: "primary", demoSeededAt: { $ne: null } });
  if (alreadySeeded) return;

  const platformReady = await ensureDemoPlatform(settings);
  if (!platformReady) return;
  if (!await ensureDemoBranchData(settings)) return;
  await PlatformData.updateOne({ key: "primary" }, { $set: { demoSeededAt: new Date() } });
}
