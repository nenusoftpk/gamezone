import { NextResponse } from "next/server";
import { clearBranchCookie } from "@/lib/branch-session";
import { clearSuperadminCookie } from "@/lib/superadmin-token";

export async function POST() {
  const response = NextResponse.json({ ok: true });
  clearSuperadminCookie(response);
  clearBranchCookie(response);
  return response;
}
