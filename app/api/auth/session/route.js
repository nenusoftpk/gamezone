import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import Superadmin from "@/lib/models/Superadmin";
import { COOKIE_NAME, getSuperadminAuthSecret, verifySuperadminToken } from "@/lib/superadmin-token";
import { getBranchSession } from "@/lib/branch-auth";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

export async function GET(request) {
  try {
    const superadminToken = request.cookies.get(COOKIE_NAME)?.value;
    const superadmin = await verifySuperadminToken(superadminToken, getSuperadminAuthSecret());
    if (superadmin) {
      await connectToDatabase();
      const account = await Superadmin.findById(superadmin.sub).lean();
      if (account?.role === "superadmin") {
        return NextResponse.json({ account: { id: String(account._id), role: "superadmin", name: account.name } }, { headers: { "Cache-Control": "no-store" } });
      }
    }
    const auth = await getBranchSession(request);
    if (auth.error) {
      if (auth.status >= 500) return NextResponse.json({ error: auth.error }, { status: auth.status, headers: { "Cache-Control": "no-store" } });
      return NextResponse.json({ account: null }, { headers: { "Cache-Control": "no-store" } });
    }
    const session = auth.session;
    if (session.role === "customer") {
      const branch = await BranchData.findOne({ tenantId: session.tenantId }).lean();
      const customer = branch?.data.customers?.find((entry) => String(entry.id) === session.customerId);
      if (!customer) return NextResponse.json({ account: null }, { headers: { "Cache-Control": "no-store" } });
    }
    const account = {
      id: session.sub,
      role: session.role,
      name: session.name,
      tenantId: session.tenantId,
      stationLimit: auth.tenant.stationLimit,
      ...(session.role === "employee" ? { employeeId: session.employeeId } : {}),
      ...(session.role === "customer" ? { customerId: session.customerId } : {}),
    };
    return NextResponse.json({ account }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("Session restore failed:", error?.name || "UnknownError");
    return NextResponse.json({ error: "Could not restore sign-in session." }, { status: 503 });
  }
}
