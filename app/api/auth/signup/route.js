import bcrypt from "bcryptjs";
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import PlatformData from "@/lib/models/PlatformData";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

const DAY = 86400000;
const fail = (error, status = 400) => NextResponse.json({ error }, { status });
const isRecord = (value) => value && typeof value === "object" && !Array.isArray(value);

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Enter valid signup information.");
  }

  const name = typeof body?.name === "string" ? body.name.trim() : "";
  const owner = typeof body?.owner === "string" ? body.owner.trim() : "";
  const username = typeof body?.username === "string" ? body.username.trim().toLowerCase() : "";
  const password = body?.password;
  if (!name || name.length > 100 || !owner || owner.length > 100
    || !/^[a-z0-9][a-z0-9._-]{2,63}$/.test(username) || !/[a-z]/.test(username)
    || typeof password !== "string" || password.length < 8 || password.length > 128) {
    return fail("Enter a business name, owner name, username with at least one letter, and a password of 8-128 characters.");
  }

  const reservedUsernames = [
    "superadmin",
    process.env.DEMO_ADMIN_USERNAME?.trim().toLowerCase(),
    process.env.DEMO_EMPLOYEE_USERNAME?.trim().toLowerCase(),
  ].filter(Boolean);
  if (reservedUsernames.includes(username)) return fail("That username is reserved. Choose another username.", 409);

  try {
    await connectToDatabase();
    const platform = await PlatformData.findOne({ key: "primary" });
    if (!platform || !isRecord(platform.data?.plans) || !Object.keys(platform.data.plans).length
      || !Array.isArray(platform.data.tenants) || !Array.isArray(platform.data.branchAdmins)) {
      return fail("Tenant signup is not available yet. Please try again later.", 503);
    }

    const data = platform.data;
    if (data.tenants.some((tenant) => tenant.name.toLowerCase() === name.toLowerCase())) {
      return fail("A business with that name is already registered.", 409);
    }
    if (data.branchAdmins.some((account) => account.username.toLowerCase() === username)) {
      return fail("That username is already in use.", 409);
    }
    const existingEmployee = await BranchData.findOne({
      "data.accounts": { $elemMatch: { role: "employee", username: { $regex: `^${username}$`, $options: "i" } } },
    }).select("_id").lean();
    if (existingEmployee) return fail("That username is already in use.", 409);

    const tenantId = randomUUID();
    const trialPlan = Object.prototype.hasOwnProperty.call(data.plans, "Basic") ? "Basic" : Object.keys(data.plans)[0];
    data.tenants.push({
      id: tenantId,
      name,
      owner,
      plan: trialPlan,
      stationLimit: 1,
      status: "Trial",
      renewsAt: Date.now() + 14 * DAY,
      on: true,
    });
    data.branchAdmins.push({
      id: randomUUID(),
      tenantId,
      username,
      passwordHash: await bcrypt.hash(password, 12),
      name: owner,
      active: true,
    });
    data.platformAudit.unshift(["Branch created", owner, `${name} · ${trialPlan} · 14-day trial`, Date.now()]);
    platform.markModified("data");
    await platform.save();
    return NextResponse.json({ created: true }, { status: 201 });
  } catch (error) {
    if (error?.name === "VersionError") return fail("Signup data changed in another request. Please try again.", 409);
    console.error("Tenant signup failed:", error?.name || "UnknownError");
    return fail("Could not create your account. Check the server and try again.", 503);
  }
}
