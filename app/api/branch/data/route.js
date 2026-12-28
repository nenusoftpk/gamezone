import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import { PKG0 } from "@/lib/data";
import BranchData from "@/lib/models/BranchData";
import { getBranchSession } from "@/lib/branch-auth";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

const ARRAY_KEYS = ["customers", "stations", "sessions", "ledger", "employees", "accounts", "equipment", "gamesLibrary", "packages", "cafeStock", "cafeOrders", "refunds", "shifts", "shiftProfiles", "cashHandovers", "audit", "expenses", "customerCredits", "payroll"];
const fail = (error, status = 400) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
const digits = (value) => String(value || "").replace(/\D/g, "");
const publicData = (data) => ({
  ...data,
  packages: Array.isArray(data.packages) ? data.packages : PKG0.map((pack) => ({ ...pack })),
  cashHandovers: Array.isArray(data.cashHandovers) ? data.cashHandovers : [],
  payroll: Array.isArray(data.payroll) ? data.payroll : [],
  shiftProfiles: Array.isArray(data.shiftProfiles) ? data.shiftProfiles : [],
  customers: data.customers.map(({ password, passwordHash, ...customer }) => customer),
  accounts: data.accounts.map(({ password, passwordHash, ...account }) => account),
});

async function normalizeData(input, session) {
  if (!input || typeof input !== "object" || ARRAY_KEYS.some((key) => {
    if (["packages", "cashHandovers", "payroll", "shiftProfiles"].includes(key) && input[key] === undefined) return false;
    return !Array.isArray(input[key]) || input[key].length > 50000;
  })) {
    return { error: "Branch data is incomplete or too large to initialize." };
  }
  const data = Object.fromEntries(ARRAY_KEYS.map((key) => [
    key,
    key === "packages" && input[key] === undefined ? PKG0.map((pack) => ({ ...pack }))
      : ["cashHandovers", "payroll", "shiftProfiles"].includes(key) && input[key] === undefined ? [] : input[key],
  ]));
  const packageIds = new Set();
  const packageNames = new Set();
  for (const pack of data.packages) {
    const name = typeof pack?.n === "string" ? pack.n.trim() : "";
    if (!pack || typeof pack.id !== "string" || !pack.id || !name || name.length > 80
      || !Number.isInteger(pack.min) || pack.min < 1 || pack.min > 10080
      || !Number.isFinite(pack.price) || pack.price <= 0
      || !Number.isInteger(pack.days) || pack.days < 1 || pack.days > 3650
      || typeof pack.on !== "boolean" || packageIds.has(pack.id) || packageNames.has(name.toLowerCase())) {
      return { error: "A package record contains invalid values." };
    }
    pack.n = name;
    packageIds.add(pack.id);
    packageNames.add(name.toLowerCase());
  }
  const customerPhones = new Set();
  const customers = [];
  for (const customer of data.customers) {
    if (!customer || (typeof customer.id !== "string" && typeof customer.id !== "number")
      || typeof customer.name !== "string" || !customer.name.trim()
      || typeof customer.phone !== "string") return { error: "A customer record contains invalid values." };
    const username = digits(customer.phone);
    if (username && customerPhones.has(username)) return { error: "Customer phone numbers must be unique within the branch." };
    if (username) customerPhones.add(username);
    const password = typeof customer.password === "string" && customer.password
      ? customer.password
      : username.length >= 4 ? username.slice(-4) : "";
    const rest = { ...customer };
    delete rest.password;
    delete rest.passwordHash;
    customers.push({
      ...rest,
      username,
      ...(password ? { passwordHash: await bcrypt.hash(password, 12) } : {}),
    });
  }
  data.customers = customers;

  const usernames = new Set();
  const accounts = [];
  for (const account of data.accounts) {
    if (!account || account.role !== "employee" || (typeof account.id !== "string" && typeof account.id !== "number")
      || typeof account.username !== "string" || !account.username.trim() || account.username.trim().length > 64
      || typeof account.name !== "string" || !account.name.trim()) return { error: "An employee account contains invalid values." };
    const username = account.username.trim().toLowerCase();
    if (usernames.has(username)) return { error: "Employee usernames must be unique within the branch." };
    usernames.add(username);
    const password = typeof account.password === "string" ? account.password : "";
    if (!password) return { error: `Set a password for employee ${account.name} before initializing the branch.` };
    const rest = { ...account };
    delete rest.password;
    delete rest.passwordHash;
    accounts.push({
      ...rest,
      username,
      tenantId: session.tenantId,
      passwordHash: await bcrypt.hash(password, 12),
    });
  }
  data.accounts = accounts;
  data.employees = data.employees.filter(Boolean).map((employee) => ({ ...employee, tenantId: session.tenantId }));
  return { data };
}

function publicResponse(branch) {
  return NextResponse.json({
    initialized: true,
    data: publicData(branch.data),
    version: branch.__v || 0,
    updatedAt: branch.updatedAt,
    serverTime: Date.now(),
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function GET(request) {
  const auth = await getBranchSession(request, ["admin", "employee"]);
  if (auth.error) return fail(auth.error, auth.status);
  try {
    await connectToDatabase();
    const since = new URL(request.url).searchParams.get("since");
    if (since !== null && /^\d+$/.test(since)) {
      const current = await BranchData.findOne({ tenantId: auth.session.tenantId }).select("__v").lean();
      if (!current) return NextResponse.json({ initialized: false }, { headers: { "Cache-Control": "no-store" } });
      if ((current.__v || 0) <= Number(since)) {
        return NextResponse.json({ initialized: true, changed: false, version: current.__v || 0, serverTime: Date.now() }, { headers: { "Cache-Control": "no-store" } });
      }
    }
    const branch = await BranchData.findOne({ tenantId: auth.session.tenantId });
    if (!branch) return NextResponse.json({ initialized: false }, { headers: { "Cache-Control": "no-store" } });
    return publicResponse(branch);
  } catch (error) {
    console.error("Branch data read failed:", error?.name || "UnknownError");
    return fail("Could not load branch data from MongoDB.", 503);
  }
}

export async function POST(request) {
  const auth = await getBranchSession(request, ["admin"]);
  if (auth.error) return fail(auth.error, auth.status);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid branch migration data.");
  }
  try {
    await connectToDatabase();
    const existing = await BranchData.findOne({ tenantId: auth.session.tenantId });
    if (existing) return publicResponse(existing);
    const normalized = await normalizeData(body?.data, auth.session);
    if (normalized.error) return fail(normalized.error);
    const branch = await BranchData.create({ tenantId: auth.session.tenantId, data: normalized.data });
    return publicResponse(branch);
  } catch (error) {
    if (error?.code === 11000) {
      const branch = await BranchData.findOne({ tenantId: auth.session.tenantId });
      if (branch) return publicResponse(branch);
    }
    console.error("Branch data migration failed:", error?.name || "UnknownError");
    return fail("Could not initialize branch data in MongoDB.", 503);
  }
}
