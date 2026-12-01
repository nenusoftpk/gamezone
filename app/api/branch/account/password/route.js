import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import PlatformData from "@/lib/models/PlatformData";
import { getBranchSession } from "@/lib/branch-auth";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

const fail = (error, status = 400) => NextResponse.json({ error }, { status });

export async function PATCH(request) {
  const auth = await getBranchSession(request, ["admin", "employee"]);
  if (auth.error) return fail(auth.error, auth.status);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Enter your current and new password.");
  }
  if (typeof body?.current !== "string" || typeof body?.next !== "string" || body.next.length < 8 || body.next.length > 200) {
    return fail("New password must be between 8 and 200 characters.");
  }
  try {
    await connectToDatabase();
    let version;
    if (auth.session.role === "admin") {
      const platform = await PlatformData.findOne({ key: "primary" });
      const account = platform?.data.branchAdmins?.find((entry) => entry.id === auth.session.sub && entry.tenantId === auth.session.tenantId);
      if (!account || !await bcrypt.compare(body.current, account.passwordHash)) return fail("Current password is incorrect.", 401);
      account.passwordHash = await bcrypt.hash(body.next, 12);
      platform.markModified("data");
      await platform.save();
    } else {
      const branch = await BranchData.findOne({ tenantId: auth.session.tenantId });
      const account = branch?.data.accounts?.find((entry) => entry.id === auth.session.sub && entry.role === "employee");
      if (!branch || !account || !await bcrypt.compare(body.current, account.passwordHash)) return fail("Current password is incorrect.", 401);
      account.passwordHash = await bcrypt.hash(body.next, 12);
      branch.markModified("data");
      await branch.save();
      version = branch.__v;
    }
    return NextResponse.json({ ok: true, version });
  } catch (error) {
    console.error("Branch password update failed:", error?.name || "UnknownError");
    return fail("Could not save your password to MongoDB.", 503);
  }
}
