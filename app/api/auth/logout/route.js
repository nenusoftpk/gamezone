import { NextResponse } from "next/server";
import { clearBranchCookie } from "@/lib/branch-session";
import { clearSuperadminCookie } from "@/lib/superadmin-token";

export async function POST(request) {
  const response = NextResponse.json({ ok: true });
  clearSuperadminCookie(response, request);
  clearBranchCookie(response, request);
  return response;
}
