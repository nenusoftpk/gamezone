import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import { getBranchSession } from "@/lib/branch-auth";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

export async function GET(request) {
  const auth = await getBranchSession(request, ["customer"]);
  if (auth.error) return NextResponse.json({ error: auth.error }, { status: auth.status });
  try {
    await connectToDatabase();
    const branch = await BranchData.findOne({ tenantId: auth.session.tenantId }).lean();
    const customer = branch?.data.customers?.find((entry) => String(entry.id) === auth.session.customerId);
    if (!customer) return NextResponse.json({ error: "Customer account could not be found." }, { status: 404 });
    const { password, passwordHash, ...safeCustomer } = customer;
    const sessions = (branch.data.sessions || []).filter((entry) => String(entry.customerId) === auth.session.customerId);
    const topups = (branch.data.ledger || []).filter((entry) => String(entry.customerId) === auth.session.customerId && entry.type === "topup");
    const activeStations = (branch.data.stations || [])
      .filter((station) => String(station.active?.customerId) === auth.session.customerId)
      .map((station) => ({ ...station, active: { ...station.active } }));
    return NextResponse.json({ customer: safeCustomer, sessions, topups, activeStations, updatedAt: branch.updatedAt }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Customer dashboard read failed:", error?.name || "UnknownError");
    return NextResponse.json({ error: "Could not load customer information from MongoDB." }, { status: 503 });
  }
}
