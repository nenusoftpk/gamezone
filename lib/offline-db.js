import Dexie from "dexie";

const offlineDb = new Dexie("gaming-zone-offline");
offlineDb.version(1).stores({
  branchSnapshots: "id, tenantId",
  branchOutbox: "++id, operationId, tenantId, actorId, role, status, createdAt",
});

export async function getCachedBranch() {
  return offlineDb.branchSnapshots.get("active");
}

export async function getServerBranch() {
  return offlineDb.branchSnapshots.get("server");
}

export async function clearCachedBranch() {
  await offlineDb.branchSnapshots.bulkDelete(["active", "server"]);
}

export async function cacheBranch(data, account, version) {
  await offlineDb.transaction("rw", offlineDb.branchSnapshots, async () => {
    await offlineDb.branchSnapshots.put(snapshotRecord(data, account, version, "server"));
    await offlineDb.branchSnapshots.put(snapshotRecord(data, account, version, "active"));
  });
}

export async function cacheActiveBranch(data, account, version) {
  await offlineDb.branchSnapshots.put(snapshotRecord(data, account, version, "active"));
}

export async function acknowledgeBranchCommand(data, account, version, outboxId) {
  await offlineDb.transaction("rw", offlineDb.branchSnapshots, offlineDb.branchOutbox, async () => {
    await offlineDb.branchSnapshots.put(snapshotRecord(data, account, version, "server"));
    await offlineDb.branchSnapshots.put(snapshotRecord(data, account, version, "active"));
    await offlineDb.branchOutbox.delete(outboxId);
  });
}

const snapshotRecord = (data, account, version, id = "active") => ({
  id,
  tenantId: String(account.tenantId),
  user: {
    id: account.id,
    role: account.role,
    name: account.name,
    tenantId: String(account.tenantId),
    stationLimit: account.stationLimit,
    employeeId: account.employeeId,
    customerId: account.customerId,
  },
  data: structuredClone(data),
  version,
  updatedAt: Date.now(),
});

export async function queueAndCacheBranch(command, data, account, version) {
  let id;
  await offlineDb.transaction("rw", offlineDb.branchSnapshots, offlineDb.branchOutbox, async () => {
    const savedServer = await offlineDb.branchSnapshots.get("server");
    const lastSnapshot = await offlineDb.branchSnapshots.get("active");
    if (!savedServer && lastSnapshot) await offlineDb.branchSnapshots.put({ ...lastSnapshot, id: "server" });
    id = await offlineDb.branchOutbox.add({
      ...command,
      status: "pending",
      createdAt: command.createdAt || Date.now(),
      error: "",
    });
    await offlineDb.branchSnapshots.put(snapshotRecord(data, account, version));
  });
  return id;
}

export async function queueBranchCommand(command) {
  return offlineDb.branchOutbox.add({
    ...command,
    status: "pending",
    createdAt: command.createdAt || Date.now(),
    error: "",
  });
}

export async function getBranchQueue(tenantId, actorId, role) {
  return offlineDb.branchOutbox
    .where("tenantId").equals(String(tenantId))
    .and((entry) => String(entry.actorId) === String(actorId) && entry.role === role)
    .sortBy("id");
}

export async function updateQueuedCommand(id, patch) {
  await offlineDb.branchOutbox.update(id, patch);
}

export async function removeQueuedCommand(id) {
  await offlineDb.branchOutbox.delete(id);
}
