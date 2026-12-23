import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import PlatformData from "@/lib/models/PlatformData";
import { connectToDatabase } from "@/lib/mongodb";
import { createBranchToken, getBranchAuthSecret, setBranchCookie } from "@/lib/branch-session";
import { seedDemoTenantForLogin } from "@/lib/demo-tenant-seeder";
import { getStationLimit } from "@/lib/station-limits";

export const runtime = "nodejs";

const fail = (error, status = 400) => NextResponse.json({ error }, { status });
const digits = (value) => String(value || "").replace(/\D/g, "");

export async function POST(request) {
  let credentials;
  try {
    credentials = await request.json();
  } catch {
    return fail("Enter a valid username and password.");
  }
  if (typeof credentials?.username !== "string" || typeof credentials?.password !== "string") {
    return fail("Enter a valid username and password.");
  }
  try {
    await connectToDatabase();
    await seedDemoTenantForLogin(credentials.username, credentials.password);
    const platform = await PlatformData.findOne({ key: "primary" }).lean();
    if (!platform) return fail("Branch accounts are not initialized yet.", 404);
    const username = credentials.username.trim().toLowerCase();
    const phone = digits(username);
    const identityFilters = [{ "data.accounts.username": username }];
    if (phone) identityFilters.push({ "data.customers.username": phone });
    const branches = await BranchData.find({ $or: identityFilters }).lean();
    const matches = [];
    for (const branch of branches) {
      const tenant = platform.data.tenants.find((entry) => String(entry.id) === branch.tenantId && entry.on);
      if (!tenant) continue;
      for (const account of branch.data.accounts || []) {
        const employee = branch.data.employees?.find((entry) => String(entry.id) === String(account.employeeId) && entry.on);
        if (account.role === "employee" && account.active && employee
          && account.username.toLowerCase() === username && await bcrypt.compare(credentials.password, account.passwordHash)) {
          matches.push({
            id: account.id,
            role: "employee",
            name: account.name,
            tenantId: branch.tenantId,
            employeeId: account.employeeId,
            stationLimit: getStationLimit(tenant, platform.data.plans),
          });
        }
      }
      if (phone) {
        for (const customer of branch.data.customers || []) {
          const customerUsername = customer.username || digits(customer.phone);
          if (customerUsername === phone && customer.passwordHash
            && await bcrypt.compare(credentials.password, customer.passwordHash)) {
            matches.push({ id: String(customer.id), role: "customer", name: customer.name, tenantId: branch.tenantId, customerId: String(customer.id) });
          }
        }
      }
    }
    if (matches.length !== 1) return fail(matches.length > 1
      ? "These credentials are assigned to more than one branch. Contact your branch admin."
      : "Username or password is incorrect.", 401);
    const account = matches[0];
    const token = await createBranchToken(account, getBranchAuthSecret());
    const response = NextResponse.json({ account });
    setBranchCookie(response, token, request);
    return response;
  } catch (error) {
    console.error("Branch sign-in failed:", error?.name || "UnknownError");
    return fail("Branch sign-in is unavailable. Check MongoDB and try again.", 503);
  }
}
