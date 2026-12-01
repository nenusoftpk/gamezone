import bcrypt from "bcryptjs";
import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import { getBranchSession } from "@/lib/branch-auth";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

export async function PATCH(request) {
  const auth = await getBranchSession(request, ["admin"]);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Enter a valid employee and password." }, { status: 400 });
  }
  if ((typeof body?.employeeId !== "string" && typeof body?.employeeId !== "number")
    || typeof body.password !== "string" || body.password.length < 8 || body.password.length > 200) {
    return NextResponse.json({ error: "Enter an employee and a password of at least 8 characters." }, { status: 400 });
  }
  try {
    await connectToDatabase();
    const branch = await BranchData.findOne({ tenantId: auth.session.tenantId });
    const account = branch?.data.accounts?.find((entry) => entry.role === "employee" && String(entry.employeeId) === String(body.employeeId));
    if (!branch || !account) return NextResponse.json({ error: "Employee account could not be found." }, { status: 404 });
    account.passwordHash = await bcrypt.hash(body.password, 12);
    branch.markModified("data");
    await branch.save();
    return NextResponse.json({ ok: true, version: branch.__v });
  } catch (error) {
    console.error("Employee password reset failed:", error?.name || "UnknownError");
    return NextResponse.json({ error: "Could not save the employee password to MongoDB." }, { status: 503 });
  }
}
