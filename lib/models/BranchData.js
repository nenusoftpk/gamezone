import mongoose from "mongoose";

const branchDataSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, unique: true },
  data: { type: mongoose.Schema.Types.Mixed, required: true },
  operationReceipts: {
    type: [{ operationId: { type: String, required: true }, result: { type: mongoose.Schema.Types.Mixed, required: true } }],
    default: [],
  },
}, { timestamps: true, optimisticConcurrency: true, minimize: false });

branchDataSchema.index({ "data.accounts.username": 1 });
branchDataSchema.index({ "data.customers.username": 1 });

export default mongoose.models.BranchData || mongoose.model("BranchData", branchDataSchema);
