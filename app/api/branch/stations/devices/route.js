import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import BranchData from "@/lib/models/BranchData";
import Esp32Device from "@/lib/models/Esp32Device";
import { getBranchSession } from "@/lib/branch-auth";
import { getBranchAuthSecret } from "@/lib/branch-session";
import { connectToDatabase } from "@/lib/mongodb";

export const runtime = "nodejs";

const fail = (error, status = 400) => NextResponse.json({ error }, {
  status,
  headers: { "Cache-Control": "no-store" },
});
const tokenHash = (token) => createHash("sha256").update(token).digest("hex");
const encryptionKey = () => createHash("sha256")
  .update(`gamezone:esp32-device-key:v1:${getBranchAuthSecret()}`)
  .digest();
const encryptDeviceKey = (deviceKey) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(deviceKey, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
};
const decryptDeviceKey = (value) => {
  const parts = value.split(".");
  if (parts.length !== 3) throw new Error("Invalid encrypted device key.");
  const [iv, tag, encrypted] = parts.map((part) => Buffer.from(part, "base64url"));
  if (iv.length !== 12 || tag.length !== 16 || encrypted.length === 0) {
    throw new Error("Invalid encrypted device key.");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
};
const validStationId = (id) => (typeof id === "string" || typeof id === "number")
  && String(id).length > 0 && String(id).length <= 100;

export async function GET(request) {
  const auth = await getBranchSession(request, ["admin"]);
  if (auth.error) return fail(auth.error, auth.status);
  const url = new URL(request.url);
  const revealKey = url.searchParams.get("revealKey") === "1";
  try {
    await connectToDatabase();
    if (revealKey) {
      const stationId = url.searchParams.get("stationId");
      if (!validStationId(stationId)) return fail("Choose a valid station.", 400);
      const device = await Esp32Device.findOne({
        tenantId: auth.session.tenantId,
        stationId: String(stationId),
      }).select("+encryptedToken").lean();
      if (!device) return fail("No ESP32 is paired with this station.", 404);
      if (!device.encryptedToken) {
        return fail("This key cannot be recovered yet. Rotate the key once to enable copying it later.", 409);
      }
      const deviceKey = decryptDeviceKey(device.encryptedToken);
      if (tokenHash(deviceKey) !== device.tokenHash) throw new Error("Recovered ESP32 key does not match its stored hash.");
      return NextResponse.json({
        deviceKey,
        endpoint: `${url.origin}/api/esp32/desired`,
      }, { headers: { "Cache-Control": "no-store" } });
    }

    const records = await Esp32Device.find({ tenantId: auth.session.tenantId })
      .select("stationId lastSeen")
      .lean();
    const now = Date.now();
    return NextResponse.json({
      devices: records.map((device) => ({
        stationId: device.stationId,
        paired: true,
        lastSeen: device.lastSeen,
        online: !!device.lastSeen && now - new Date(device.lastSeen).getTime() <= 30000,
      })),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error(revealKey ? "ESP32 device key retrieval failed:" : "ESP32 device status read failed:", error?.name || "UnknownError");
    return fail(revealKey ? "Could not retrieve the ESP32 key." : "Could not load ESP32 device status.", 503);
  }
}

export async function POST(request) {
  const auth = await getBranchSession(request, ["admin"]);
  if (auth.error) return fail(auth.error, auth.status);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid ESP32 pairing request.");
  }
  if (!validStationId(body?.stationId)) return fail("Choose a valid station.");

  try {
    await connectToDatabase();
    const branch = await BranchData.findOne({ tenantId: auth.session.tenantId }).select("data").lean();
    const station = branch?.data?.stations?.find((entry) => String(entry.id) === String(body.stationId));
    if (!station) return fail("Station could not be found.", 404);
    if (station.active) return fail("End the running session before pairing or rotating this station’s ESP32 key.", 409);

    const deviceKey = randomBytes(32).toString("base64url");
    await Esp32Device.findOneAndUpdate(
      { tenantId: auth.session.tenantId, stationId: String(station.id) },
      {
        $set: {
          tokenHash: tokenHash(deviceKey),
          encryptedToken: encryptDeviceKey(deviceKey),
          pairedAt: new Date(),
          lastSeen: null,
        },
        $setOnInsert: { tenantId: auth.session.tenantId, stationId: String(station.id) },
      },
      { upsert: true, new: true, runValidators: true },
    );
    return NextResponse.json({
      paired: true,
      deviceKey,
      endpoint: `${new URL(request.url).origin}/api/esp32/desired`,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("ESP32 device pairing failed:", error?.name || "UnknownError");
    return fail("Could not pair the ESP32. Please try again.", 503);
  }
}

export async function DELETE(request) {
  const auth = await getBranchSession(request, ["admin"]);
  if (auth.error) return fail(auth.error, auth.status);
  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid ESP32 unpair request.");
  }
  if (!validStationId(body?.stationId)) return fail("Choose a valid station.");

  try {
    await connectToDatabase();
    const branch = await BranchData.findOne({ tenantId: auth.session.tenantId }).select("data").lean();
    const station = branch?.data?.stations?.find((entry) => String(entry.id) === String(body.stationId));
    if (!station) return fail("Station could not be found.", 404);
    if (station.active) return fail("End the running session before unpairing this station’s ESP32.", 409);
    if (station.powerDesired === true) return fail("Request power off before unpairing this station’s ESP32.", 409);
    await Esp32Device.deleteOne({
      tenantId: auth.session.tenantId,
      stationId: String(body.stationId),
    });
    return NextResponse.json({ paired: false }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    console.error("ESP32 device unpair failed:", error?.name || "UnknownError");
    return fail("Could not unpair the ESP32. Please try again.", 503);
  }
}
