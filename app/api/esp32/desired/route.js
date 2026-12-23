import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import Esp32Device from "@/lib/models/Esp32Device";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

const fail = (error, status) => NextResponse.json({ error }, {
  status,
  headers: { "Cache-Control": "no-store" },
});

export async function GET(request) {
  const deviceKey = request.headers.get("x-device-key") || "";
  if (!/^[A-Za-z0-9_-]{40,60}$/.test(deviceKey)) return fail("Unauthorized.", 401);

  try {
    await connectToDatabase();
    const tokenHash = createHash("sha256").update(deviceKey).digest("hex");
    const device = await Esp32Device.findOne({ tokenHash }).lean();
    if (!device) return fail("Unauthorized.", 401);

    const branch = await BranchData.findOne({ tenantId: device.tenantId }).select("data").lean();
    const station = branch?.data?.stations?.find((entry) => String(entry.id) === device.stationId);
    if (!station) return fail("Paired station no longer exists.", 404);

    const now = Date.now();
    if (!device.lastSeen || now - new Date(device.lastSeen).getTime() >= 10000) {
      await Esp32Device.updateOne({ _id: device._id }, { $set: { lastSeen: new Date(now) } });
    }

    return new NextResponse(station.powerDesired === true ? "1" : "0", {
      headers: { "Cache-Control": "no-store", "Content-Type": "text/plain; charset=utf-8" },
    });
  } catch (error) {
    console.error("ESP32 desired-state poll failed:", error?.name || "UnknownError");
    return fail("Could not read station power state.", 503);
  }
}
