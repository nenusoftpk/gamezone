import mongoose from "mongoose";

const esp32DeviceSchema = new mongoose.Schema({
  tenantId: { type: String, required: true },
  stationId: { type: String, required: true },
  tokenHash: { type: String, required: true, unique: true },
  encryptedToken: { type: String, select: false },
  lastSeen: { type: Date, default: null },
  pairedAt: { type: Date, required: true },
}, { timestamps: true });

esp32DeviceSchema.index({ tenantId: 1, stationId: 1 }, { unique: true });

export default mongoose.models.Esp32Device || mongoose.model("Esp32Device", esp32DeviceSchema);
