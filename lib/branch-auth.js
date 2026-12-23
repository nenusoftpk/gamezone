import { connectToDatabase } from "@/lib/mongodb";
import BranchData from "@/lib/models/BranchData";
import PlatformData from "@/lib/models/PlatformData";
import { BRANCH_COOKIE_NAME, getBranchAuthSecret, verifyBranchToken } from "@/lib/branch-session";
import { getStationLimit } from "@/lib/station-limits";

export async function getBranchSession(request, roles) {
  let secret;
  try {
    secret = getBranchAuthSecret();
  } catch {
    return { error: "Branch authentication is not configured.", status: 503 };
  }
  const session = await verifyBranchToken(request.cookies.get(BRANCH_COOKIE_NAME)?.value, secret);
  if (!session) return { error: "Sign in to continue.", status: 401 };
  if (roles && !roles.includes(session.role)) return { error: "You do not have permission to perform this action.", status: 403 };

  try {
    await connectToDatabase();
    const platform = await PlatformData.findOne({ key: "primary" }).lean();
    const tenant = platform?.data?.tenants?.find((entry) => String(entry.id) === session.tenantId && entry.on);
    if (!tenant) return { error: "This branch is inactive.", status: 403 };
    if (session.role === "admin") {
      const account = platform.data.branchAdmins?.find((entry) => entry.id === session.sub && entry.tenantId === session.tenantId && entry.active);
      if (!account) return { error: "This branch account is inactive.", status: 403 };
    } else {
      const branch = await BranchData.findOne({ tenantId: session.tenantId }).lean();
      if (!branch) return { error: "Branch workspace is not initialized.", status: 404 };
      if (session.role === "employee") {
        const account = branch.data.accounts?.find((entry) => entry.id === session.sub && entry.role === "employee" && entry.active);
        const employee = branch.data.employees?.find((entry) => String(entry.id) === session.employeeId && entry.on);
        if (!account || !employee) return { error: "This employee account is inactive.", status: 403 };
      } else {
        const customer = branch.data.customers?.find((entry) => String(entry.id) === session.customerId);
        if (!customer) return { error: "This customer account is no longer available.", status: 403 };
      }
    }
    return { session, tenant: { ...tenant, stationLimit: getStationLimit(tenant, platform.data.plans) } };
  } catch (error) {
    console.error("Branch session verification failed:", error?.name || "UnknownError");
    return { error: "Could not verify branch access in MongoDB.", status: 503 };
  }
}
