import bcrypt from "bcryptjs";
import { randomInt, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { PKG0 } from "@/lib/data";
import { cost, gameRates, isActiveMember, MEMBERSHIP_DAYS, RATES } from "@/lib/billing";
import { cashCollectionAmount, getUnhandedCashEntries } from "@/lib/cash-handover";
import { payrollSummary, validPayrollMonth } from "@/lib/payroll";
import { applyPlanBalance, planBalance } from "@/lib/membership-plans";
import { getBranchSession } from "@/lib/branch-auth";
import { connectToDatabase } from "@/lib/mongodb";
import { STATION_LIMIT_REACHED_MESSAGE } from "@/lib/station-limits";
import BranchData from "@/lib/models/BranchData";
import Esp32Device from "@/lib/models/Esp32Device";

export const runtime = "nodejs";

const METHODS = ["Cash", "Easypaisa", "JazzCash", "Bank transfer", "Online payment gateway"];
const fail = (error, status = 400) => NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
const sameId = (left, right) => String(left) === String(right);
const digits = (value) => String(value || "").replace(/\D/g, "");
const publicData = (data) => ({
  ...data,
  cashHandovers: Array.isArray(data.cashHandovers) ? data.cashHandovers : [],
  customers: data.customers.map(({ password, passwordHash, ...customer }) => customer),
  accounts: data.accounts.map(({ password, passwordHash, ...account }) => account),
});
const nextReceiptNo = (data) => {
  const maximum = (data.ledger || []).reduce((value, entry) => {
    const number = Number(String(entry.no || "").replace(/\D/g, ""));
    return Number.isFinite(number) ? Math.max(value, number) : value;
  }, 1000);
  return `R-${maximum + 1}`;
};
const newNumericId = () => Date.now() * 1000 + randomInt(1000);
const validAmount = (value) => Number.isFinite(value) && value > 0;
const validMethod = (method, ref) => METHODS.includes(method) && (method === "Cash" || (typeof ref === "string" && !!ref.trim()));
const defaultPackages = () => PKG0.map((pack) => ({ ...pack }));
const OFFLINE_ID_TYPES = {
  customer: "number", expense: "number", station: "number", refund: "number", shift: "number", handover: "number",
  ledger: "string", package: "string", order: "string", session: "string", credit: "string",
  walletLedger: "string", paymentLedger: "string", planLedger: "string", payroll: "string", shiftProfile: "string",
};
const validOfflineIds = (ids) => {
  if (ids === undefined) return true;
  if (!ids || typeof ids !== "object" || Array.isArray(ids)) return false;
  return Object.entries(ids).every(([key, value]) => {
    const type = OFFLINE_ID_TYPES[key];
    if (!type) return false;
    return type === "number"
      ? Number.isSafeInteger(value) && value > 0
      : typeof value === "string" && /^[A-Za-z0-9_-]{1,200}$/.test(value);
  });
};

export async function POST(request) {
  const auth = await getBranchSession(request, ["admin", "employee"]);
  if (auth.error) return fail(auth.error, auth.status);

  let body;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid branch command.");
  }
  if (typeof body?.action !== "string" || !body.payload || typeof body.payload !== "object" || Array.isArray(body.payload)) {
    return fail("Invalid branch command.");
  }
  if (!validOfflineIds(body.payload.offlineIds)) return fail("Invalid offline record identifiers.");

  try {
    await connectToDatabase();
    const branch = await BranchData.findOne({ tenantId: auth.session.tenantId });
    if (!branch) return fail("Branch workspace is not initialized.", 409);
    const operationId = body.operationId;
    if (operationId !== undefined && (typeof operationId !== "string" || !/^[a-f0-9-]{36}$/i.test(operationId))) {
      return fail("Invalid branch operation identifier.");
    }
    if (operationId) {
      const previous = (branch.operationReceipts || []).find((entry) => entry.operationId === operationId);
      if (previous) {
        return NextResponse.json({
          data: publicData(branch.data),
          version: branch.__v || 0,
          result: previous.result,
          serverTime: Date.now(),
        }, { headers: { "Cache-Control": "no-store" } });
      }
    }
    const serverNow = Date.now();
    if (body.offlineTimestamp !== undefined
      && (!Number.isSafeInteger(body.offlineTimestamp)
        || body.offlineTimestamp > serverNow + 5 * 60 * 1000
        || body.offlineTimestamp < serverNow - 24 * 60 * 60 * 1000)) {
      return fail("This offline change is older than 24 hours or the device clock is incorrect. Review it and record a new change online.", 409);
    }
    if (Number.isInteger(body.version) && body.version !== branch.__v) {
      return fail("Branch data changed in another session. Refresh and try again.", 409);
    }

    const data = branch.data;
    if (!Array.isArray(data.packages)) data.packages = defaultPackages();
    if (!Array.isArray(data.payroll)) data.payroll = [];
    if (!Array.isArray(data.shiftProfiles)) data.shiftProfiles = [];
    const payload = body.payload;
    const role = auth.session.role;
    const admin = role === "admin";
    const actor = auth.session.name;
    const now = body.offlineTimestamp ?? serverNow;
    let result = {};
    const log = (action, details) => data.audit.unshift([action, actor, details, now]);
    const customer = (id) => data.customers.find((entry) => sameId(entry.id, id));
    const station = (id) => data.stations.find((entry) => sameId(entry.id, id));
    const credit = (id) => data.customerCredits.find((entry) => sameId(entry.id, id));
    const session = (id) => data.sessions.find((entry) => sameId(entry.id, id));

    switch (body.action) {
      case "wallet.topup": {
        const target = customer(payload.customerId);
        const amount = Number(payload.amount);
        if (!target || !isActiveMember(target, now) || !validAmount(amount) || !validMethod(payload.method, payload.ref)) {
          return fail("Only active members can top up. Check the customer, amount, and payment details.");
        }
        const no = nextReceiptNo(data);
        target.balance += amount;
        data.ledger.unshift({ id: payload.offlineIds?.ledger || `L${now}`, no, t: now, customerId: target.id, type: "topup", amount, method: payload.method, ref: String(payload.ref || "").trim(), by: actor });
        log("Top-up", `Added Rs ${amount.toLocaleString()} to ${target.name} (${payload.method})`);
        result = { no };
        break;
      }
      case "package.sell": {
        const target = customer(payload.customerId);
        const pack = data.packages.find((entry) => entry.id === payload.packageId && entry.on)
          || (!payload.packageId && data.packages.find((entry) => entry.n === payload.packageName && entry.on));
        if (!target || !pack || !METHODS.includes(payload.method)) return fail("Choose a valid customer, active package, and payment method.");
        const ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
        if (payload.method !== "Cash" && !ref) return fail("Enter a transaction reference for the payment.");
        const amount = Math.round((pack.min / 60) * RATES.Standard);
        const no = nextReceiptNo(data);
        target.balance += amount;
        if (!Array.isArray(target.membershipPlans)) target.membershipPlans = [];
        target.membershipPlans.push({
          id: payload.offlineIds?.membershipPlan || `plan-${now}-${randomInt(1000)}`,
          packageId: pack.id,
          name: pack.n,
          remainingMinutes: pack.min,
          remainingValue: amount,
          purchasedAt: now,
          expiresAt: now + pack.days * 86400000,
        });
        data.ledger.unshift({ id: payload.offlineIds?.ledger || `L${now}`, no, t: now, customerId: target.id, type: "package", amount, paid: pack.price, method: payload.method, ref: ref || pack.n, by: actor });
        log("Package sale", `${pack.n} sold to ${target.name} for Rs ${pack.price}`);
        result = { no, credit: amount, package: pack };
        break;
      }
      case "package.create": {
        if (!admin) return fail("Only a branch admin can manage packages.", 403);
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const minutes = Number(payload.minutes), price = Number(payload.price), days = Number(payload.days);
        if (!name || name.length > 80 || !Number.isInteger(minutes) || minutes < 1 || minutes > 10080
          || !validAmount(price) || !Number.isInteger(days) || days < 1 || days > 3650
          || data.packages.some((entry) => typeof entry.n === "string" && entry.n.toLowerCase() === name.toLowerCase())) {
          return fail("Enter a unique package name, valid play time, price, and validity period.");
        }
        data.packages.push({ id: payload.offlineIds?.package || randomUUID(), n: name, min: minutes, price, days, on: true });
        log("Package created", `${name} · ${minutes} minutes · Rs ${price}`);
        break;
      }
      case "package.update": {
        if (!admin) return fail("Only a branch admin can manage packages.", 403);
        const pack = data.packages.find((entry) => entry.id === payload.packageId);
        const patch = payload.patch;
        const name = typeof patch?.name === "string" ? patch.name.trim() : "";
        const minutes = Number(patch?.minutes), price = Number(patch?.price), days = Number(patch?.days);
        if (!pack || !name || name.length > 80 || !Number.isInteger(minutes) || minutes < 1 || minutes > 10080
          || !validAmount(price) || !Number.isInteger(days) || days < 1 || days > 3650
          || data.packages.some((entry) => entry.id !== pack.id && typeof entry.n === "string" && entry.n.toLowerCase() === name.toLowerCase())) {
          return fail("Enter valid package details and a unique name.");
        }
        Object.assign(pack, { n: name, min: minutes, price, days });
        log("Package updated", `${name} · ${minutes} minutes · Rs ${price}`);
        break;
      }
      case "package.toggle": {
        if (!admin) return fail("Only a branch admin can manage packages.", 403);
        const pack = data.packages.find((entry) => entry.id === payload.packageId);
        if (!pack) return fail("Package could not be found.", 404);
        pack.on = !pack.on;
        log(pack.on ? "Package activated" : "Package deactivated", pack.n);
        break;
      }
      case "package.delete": {
        if (!admin) return fail("Only a branch admin can manage packages.", 403);
        const index = data.packages.findIndex((entry) => entry.id === payload.packageId);
        if (index < 0) return fail("Package could not be found.", 404);
        const [pack] = data.packages.splice(index, 1);
        log("Package deleted", pack.n);
        break;
      }
      case "customer.create": {
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
        const username = digits(phone);
        if (!name || name.length > 120 || username.length < 4) return fail("Enter a customer name and phone number with at least four digits.");
        if (data.customers.some((entry) => entry.username === username || digits(entry.phone) === username)) return fail("That phone number is already in use.", 409);
        const password = username.slice(-4);
        const created = { id: payload.offlineIds?.customer || newNumericId(), name, phone, balance: 0, username, passwordHash: await bcrypt.hash(password, 12) };
        data.customers.push(created);
        log("New customer", name);
        result = { credentials: { username, password } };
        break;
      }
      case "customer.update": {
        if (!admin) return fail("Only a branch admin can update customers.", 403);
        const target = customer(payload.customerId);
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
        if (!target || !name || name.length > 120) return fail("Enter a valid customer name.", 404);
        const username = digits(phone);
        if (phone && username.length < 4) return fail("Enter a valid phone number or leave it blank.");
        if (username && data.customers.some((entry) => !sameId(entry.id, target.id) && (entry.username === username || digits(entry.phone) === username))) {
          return fail("That phone number is already in use.", 409);
        }
        const previousName = target.name;
        target.name = name;
        target.phone = phone || "—";
        if (username) {
          target.username = username;
          target.passwordHash = await bcrypt.hash(username.slice(-4), 12);
        } else {
          delete target.username;
          delete target.passwordHash;
        }
        log("Customer updated", `${previousName} → ${name}`);
        break;
      }
      case "customer.delete": {
        if (!admin) return fail("Only a branch admin can delete customers.", 403);
        const target = customer(payload.customerId);
        if (!target) return fail("Customer could not be found.", 404);
        data.stations.forEach((entry) => {
          if (sameId(entry.active?.customerId, target.id)) entry.active = null;
        });
        data.customers = data.customers.filter((entry) => !sameId(entry.id, target.id));
        data.sessions = data.sessions.filter((entry) => !sameId(entry.customerId, target.id));
        data.ledger = data.ledger.filter((entry) => !sameId(entry.customerId, target.id));
        data.customerCredits = data.customerCredits.filter((entry) => !sameId(entry.customerId, target.id));
        data.refunds = data.refunds.filter((entry) => !sameId(entry.customerId, target.id));
        data.cafeOrders = data.cafeOrders.filter((entry) => !sameId(entry.customerId, target.id));
        log("Customer deleted", `${target.name} · linked customer records removed`);
        break;
      }
      case "customer.membership.renew": {
        if (!admin) return fail("Only a branch admin can renew memberships.", 403);
        const target = customer(payload.customerId);
        if (!target) return fail("Customer could not be found.", 404);
        target.membershipExpiresAt = Math.max(now, Number.isFinite(target.membershipExpiresAt) ? target.membershipExpiresAt : now) + MEMBERSHIP_DAYS * 86400000;
        log("Membership renewed", `${target.name} · valid until ${new Date(target.membershipExpiresAt).toLocaleDateString("en-GB")}`);
        result = { membershipExpiresAt: target.membershipExpiresAt };
        break;
      }
      case "expense.create": {
        const description = typeof payload.description === "string" ? payload.description.trim() : "";
        const amount = Number(payload.amount);
        const category = typeof payload.category === "string" ? payload.category.trim() : "";
        if (!description || description.length > 300 || !category || category.length > 80 || !validAmount(amount)) return fail("Enter a valid expense category, description, and amount.");
        data.expenses.unshift({ id: payload.offlineIds?.expense || newNumericId(), category, description, amount, t: now, by: actor, recordedRole: role });
        log("Expense recorded", `${category} · Rs ${amount} · ${description}`);
        break;
      }
      case "credit.repay": {
        const target = credit(payload.creditId);
        const amount = Number(payload.amount);
        const ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
        if (!target || !validAmount(amount) || amount > target.amount - target.paid || !validMethod(payload.method, ref)) {
          return fail("Check the outstanding credit amount and payment details.");
        }
        const relatedCustomer = customer(target.customerId);
        if (!relatedCustomer) return fail("Customer could not be found.", 404);
        target.paid += amount;
        target.payments.push({ amount, method: payload.method, ref, t: now, by: actor });
        data.ledger.unshift({ id: payload.offlineIds?.ledger || `L${now}`, no: "", t: now, customerId: target.customerId, type: "credit_payment", amount, method: payload.method, ref, creditId: target.id, by: actor });
        if (target.sourceSessionId) {
          const bill = session(target.sourceSessionId);
          if (bill) {
            bill.paid += amount;
            bill.due = Math.max(0, bill.due - amount);
            bill.payments.push({ amount, method: payload.method, ref, t: now, by: actor });
          }
        }
        log("Customer credit repayment", `${relatedCustomer.name} · Rs ${amount} (${payload.method})`);
        break;
      }
      case "inventory.equipment.create": {
        if (!admin) return fail("Only a branch admin can manage equipment.", 403);
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const category = typeof payload.category === "string" ? payload.category.trim() : "";
        const total = Number(payload.total);
        if (!name || !category || !Number.isInteger(total) || total < 1 || data.equipment.some((entry) => entry.n.toLowerCase() === name.toLowerCase())) return fail("Enter valid equipment details and a unique name.");
        data.equipment.push({ n: name, c: category, total, use: 0, repair: 0 });
        log("Equipment added", `${name} · ${total}`);
        break;
      }
      case "inventory.equipment.repair": {
        if (!admin) return fail("Only a branch admin can manage equipment.", 403);
        const item = data.equipment.find((entry) => entry.n === payload.name);
        const delta = Number(payload.delta);
        if (!item || ![-1, 1].includes(delta) || item.repair + delta < 0 || item.use + item.repair + delta > item.total) return fail("The equipment repair count cannot be changed.");
        item.repair += delta;
        log("Equipment repair count changed", `${item.n} · ${item.repair} in repair`);
        break;
      }
      case "inventory.game.create": {
        if (!admin) return fail("Only a branch admin can manage the game library.", 403);
        const title = typeof payload.title === "string" ? payload.title.trim() : "";
        const genre = typeof payload.genre === "string" ? payload.genre.trim() : "";
        const rating = typeof payload.rating === "string" ? payload.rating.trim() : "";
        const players = typeof payload.players === "string" ? payload.players.trim() : "";
        const consoles = Number(payload.consoles);
        if (!title || !genre || !rating || !players || !Number.isInteger(consoles) || consoles < 1 || data.gamesLibrary.some((entry) => entry.t.toLowerCase() === title.toLowerCase())) return fail("Enter valid game details and a unique title.");
        data.gamesLibrary.push({ t: title, g: genre, r: rating, p: players, n: consoles });
        log("Game added to library", `${title} · ${consoles} consoles`);
        break;
      }
      case "inventory.game.offer.update": {
        if (!admin) return fail("Only a branch admin can manage game offers.", 403);
        const title = typeof payload.title === "string" ? payload.title.trim() : "";
        const offerRates = payload.offerRates;
        const allowed = ["perMinute", "per30Minutes", "perHour"];
        const game = data.gamesLibrary.find((entry) => entry.t.toLowerCase() === title.toLowerCase());
        if (!game || !offerRates || typeof offerRates !== "object" || Array.isArray(offerRates)
          || Object.keys(offerRates).some((unit) => !allowed.includes(unit))
          || Object.values(offerRates).some((rate) => rate !== null && (!Number.isFinite(rate) || rate <= 0))) {
          return fail("Enter valid offer rates for a game in the library.");
        }
        game.offerRates = Object.fromEntries(allowed
          .filter((unit) => Number.isFinite(offerRates[unit]) && offerRates[unit] > 0)
          .map((unit) => [unit, offerRates[unit]]));
        if (!Object.keys(game.offerRates).length) delete game.offerRates;
        const summary = Object.entries(game.offerRates || {}).map(([unit, rate]) => `${rate} ${unit}`).join(", ") || "offers removed";
        log("Game offer updated", `${game.t} · ${summary}`);
        break;
      }
      case "cafe.stock.create": {
        if (!admin) return fail("Only a branch admin can manage cafe stock.", 403);
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const quantity = Number(payload.quantity), min = Number(payload.min), price = Number(payload.price);
        if (!name || !Number.isInteger(quantity) || quantity < 0 || !Number.isInteger(min) || min < 0 || !validAmount(price) || data.cafeStock.some((entry) => entry.n.toLowerCase() === name.toLowerCase())) return fail("Enter valid cafe stock details and a unique name.");
        data.cafeStock.push({ n: name, q: quantity, min, price });
        log("Cafe stock item added", `${name} · ${quantity}`);
        break;
      }
      case "cafe.stock.adjust": {
        if (!admin) return fail("Only a branch admin can manage cafe stock.", 403);
        const item = data.cafeStock.find((entry) => entry.n === payload.name);
        const delta = Number(payload.delta);
        if (!item || !Number.isInteger(delta) || delta === 0 || item.q + delta < 0) return fail("The cafe stock quantity cannot be changed.");
        item.q += delta;
        log("Cafe stock adjusted", `${item.n} · ${delta > 0 ? "+" : ""}${delta} · ${item.q} in stock`);
        break;
      }
      case "cafe.order.create": {
        if (!Array.isArray(payload.items) || !payload.items.length || !validMethod(payload.method, payload.ref)) return fail("Enter valid order items and payment details.");
        const customerId = payload.customerId === null ? null : payload.customerId;
        if (customerId !== null && !customer(customerId)) return fail("Customer could not be found.", 404);
        const names = new Set();
        const items = payload.items.map((entry) => {
          if (!entry || typeof entry.name !== "string" || !Number.isInteger(entry.quantity) || entry.quantity < 1 || names.has(entry.name)) return null;
          names.add(entry.name);
          const stock = data.cafeStock.find((item) => item.n === entry.name);
          if (!stock || stock.q < entry.quantity) return null;
          return { name: stock.n, quantity: entry.quantity, price: stock.price };
        });
        if (items.some((entry) => !entry)) return fail("Some cafe items are unavailable in the requested quantities.");
        const total = items.reduce((sum, entry) => sum + entry.price * entry.quantity, 0);
        const orderId = payload.offlineIds?.order || `C${now}-${randomInt(1000)}`;
        items.forEach((entry) => { data.cafeStock.find((stock) => stock.n === entry.name).q -= entry.quantity; });
        data.cafeOrders.unshift({ id: orderId, customerId, items, total, method: payload.method, ref: String(payload.ref || "").trim(), by: actor, t: now });
        data.ledger.unshift({ id: payload.offlineIds?.ledger || `L${now}`, no: "", t: now, customerId, type: "cafe_order", amount: total, method: payload.method, ref: String(payload.ref || "").trim(), orderId, by: actor });
        log("Cafe order", `${customerId === null ? "Walk-in" : customer(customerId).name} · Rs ${total} (${payload.method})`);
        result = { orderId, total };
        break;
      }
      case "station.create": {
        if (!admin) return fail("Only a branch admin can add stations.", 403);
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const room = typeof payload.room === "string" ? payload.room.trim() : "";
        const model = typeof payload.model === "string" ? payload.model.trim() : "";
        const rates = payload.rates || {};
        const stationLimit = auth.tenant.stationLimit;
        if (!Number.isSafeInteger(stationLimit) || stationLimit < 1) {
          return fail("Could not verify this branch’s station limit. Please contact support.", 503);
        }
        if (data.stations.length >= stationLimit) {
          return fail(STATION_LIMIT_REACHED_MESSAGE, 403);
        }
        if (!name || !room || !model || [rates.perMinute, rates.per30Minutes, rates.perHour].some((rate) => !Number.isFinite(rate) || rate <= 0)
          || data.stations.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) return fail("Enter valid station details, positive rates, and a unique name.");
        data.stations.push({ id: payload.offlineIds?.station || newNumericId(), name, room, model, plan: "Standard", status: "ok", powerDesired: false, active: null, ratePerMinute: rates.perMinute, ratePer30Minutes: rates.per30Minutes, ratePerHour: rates.perHour });
        log("Station added", `${name} · ${room}`);
        break;
      }
      case "station.update": {
        if (!admin) return fail("Only a branch admin can update stations.", 403);
        const target = station(payload.stationId);
        const patch = payload.patch;
        if (!target || !patch || typeof patch !== "object" || Array.isArray(patch)) return fail("Station could not be found.", 404);
        const allowed = ["status", "ratePerMinute", "ratePer30Minutes", "ratePerHour"];
        if (Object.keys(patch).some((key) => !allowed.includes(key))
          || (patch.status !== undefined && !["ok", "maintenance"].includes(patch.status))
          || [patch.ratePerMinute, patch.ratePer30Minutes, patch.ratePerHour].some((rate) => rate !== undefined && (!Number.isFinite(rate) || rate <= 0))
          || (patch.status !== undefined && target.active)) return fail("The station update contains invalid values.");
        Object.assign(target, patch);
        log("Station updated", `${target.name} · rates or status`);
        break;
      }
      case "station.power": {
        if (!admin) return fail("Only a branch admin can control station power.", 403);
        const target = station(payload.stationId);
        if (!target || typeof payload.on !== "boolean") return fail("Choose a valid station power state.");
        if (target.active) return fail("Station power follows the active session. Pause or end it to change power.", 409);
        const device = await Esp32Device.findOne({
          tenantId: auth.session.tenantId,
          stationId: String(target.id),
        }).select("lastSeen").lean();
        if (!device) return fail("Pair an ESP32 with this station first.", 409);
        if (payload.on && (!device.lastSeen || Date.now() - new Date(device.lastSeen).getTime() > 30000)) {
          return fail("This station’s ESP32 is offline. Reconnect it before changing power.", 409);
        }
        target.powerDesired = payload.on;
        log(payload.on ? "Station power on" : "Station power off", target.name);
        break;
      }
      case "station.delete": {
        if (!admin) return fail("Only a branch admin can delete stations.", 403);
        const target = station(payload.stationId);
        if (!target) return fail("Station could not be found.", 404);
        if (target.active) return fail("End the running session before deleting this station.");
        if (await Esp32Device.exists({ tenantId: auth.session.tenantId, stationId: String(target.id) })) {
          return fail("Unpair this station’s ESP32 before deleting the station.", 409);
        }
        data.stations = data.stations.filter((entry) => !sameId(entry.id, target.id));
        log("Station deleted", `${target.name} · ${target.room} · ${target.model}`);
        break;
      }
      case "session.start": {
        const target = station(payload.stationId);
        const player = customer(payload.customerId);
        if (!target || !player || target.active || target.status !== "ok"
          || typeof payload.game !== "string" || !payload.game.trim() || payload.game.length > 120
          || !Number.isInteger(Number(payload.players)) || Number(payload.players) < 1 || Number(payload.players) > 4
          || !["wallet", "checkout"].includes(payload.billingMode) || !["minute", "half_hour", "hour"].includes(payload.rateUnit)) return fail("This session cannot be started with the selected details.");
        const game = data.gamesLibrary.find((entry) => entry.t === payload.game.trim());
        const rates = gameRates(target, game, player, now);
        target.active = {
          customerId: player.id, game: payload.game.trim(), players: Number(payload.players), billingMode: payload.billingMode,
          rateUnit: payload.rateUnit, by: actor, rate: rates.perHour, ratePerMinute: rates.perMinute,
          ratePer30Minutes: rates.per30Minutes, ratePerHour: rates.perHour, t0: now, pausedMs: 0, pausedAt: 0,
        };
        target.powerDesired = true;
        log("Session start", `${target.name} · ${payload.game.trim()} · ${player.name}`);
        break;
      }
      case "session.pause": {
        const target = station(payload.stationId);
        const active = target?.active;
        if (!active) return fail("There is no active session at this station.", 409);
        if (active.pausedAt) {
          active.pausedMs += now - active.pausedAt;
          active.pausedAt = 0;
          target.powerDesired = true;
          log("Session resumed", target.name);
        } else {
          active.pausedAt = now;
          target.powerDesired = false;
          log("Session paused", target.name);
        }
        break;
      }
      case "session.move": {
        const from = station(payload.fromStationId), to = station(payload.toStationId);
        if (!from?.active || !to || to.active || to.status !== "ok") return fail("The session cannot be moved to that station.");
        to.active = from.active;
        from.active = null;
        to.powerDesired = !to.active.pausedAt;
        from.powerDesired = false;
        log("Station switch", `${from.name} → ${to.name}`);
        break;
      }
      case "session.customer.update": {
        if (!admin) return fail("Only a branch admin can change the customer on a running session.", 403);
        const target = station(payload.stationId), nextCustomer = customer(payload.customerId);
        if (!target?.active || !nextCustomer) return fail("Choose a valid running session and customer.");
        const previous = customer(target.active.customerId);
        target.active.customerId = nextCustomer.id;
        log("Session customer changed", `${target.name} · ${previous?.name || "Unknown"} → ${nextCustomer.name}`);
        break;
      }
      case "session.end": {
        const target = station(payload.stationId), active = target?.active;
        if (!active) return fail("There is no active session at this station.", 409);
        const player = customer(active.customerId);
        if (!player) return fail("Session customer could not be found.", 409);
        const amount = Math.round(cost(active, now));
        const walletPaid = Math.min(player.balance, amount);
        const due = amount - walletPaid;
        player.balance -= walletPaid;
        const billId = payload.offlineIds?.session || `S${now}-${randomInt(1000)}`;
        data.sessions.unshift({
          id: billId, customerId: player.id, game: active.game, players: active.players, rateUnit: active.rateUnit || "minute",
          station: target.name, minutes: Math.round(((active.pausedAt || now) - active.t0 - active.pausedMs) / 60000),
          amount, paid: walletPaid, due, payments: [], billingMode: active.billingMode || "wallet", by: active.by || actor, t: now,
        });
        if (walletPaid > 0) data.ledger.unshift({ id: payload.offlineIds?.ledger || `L${now}`, no: "", t: now, customerId: player.id, type: "debit", amount: -walletPaid, method: target.name, ref: "", by: actor });
        log("Session end", `${target.name} · ${player.name} · Rs ${amount}${due ? ` · Rs ${due} due at checkout` : ""}`);
        target.active = null;
        target.powerDesired = false;
        result = { amount, walletPaid, due, billId };
        break;
      }
      case "session.checkout": {
        const bill = session(payload.sessionId);
        if (!bill || bill.creditId || bill.due <= 0) return fail("This bill is no longer available for checkout.", 409);
        const player = customer(bill.customerId);
        if (!player) return fail("Customer could not be found.", 404);
        const maxWallet = Math.min(player.balance, bill.due);
        const wallet = payload.walletAmount === undefined ? maxWallet : Number(payload.walletAmount);
        if (!Number.isFinite(wallet) || wallet < 0 || wallet > maxWallet) return fail("Enter a wallet amount within the available balance and bill due.");
        const balanceAfterWallet = bill.due - wallet;
        const maxPlan = planBalance(player, now);
        const plan = payload.planAmount === undefined
          ? (payload.method === "Membership plan" ? Math.min(maxPlan, balanceAfterWallet) : 0)
          : Number(payload.planAmount);
        if (!Number.isFinite(plan) || plan < 0 || plan > maxPlan || plan > balanceAfterWallet) return fail("Enter a membership plan amount within the available plan balance and bill due.");
        const balanceAfterPlan = balanceAfterWallet - plan;
        const deferred = payload.deferToCredit === true;
        const collected = deferred ? balanceAfterPlan : payload.paymentAmount === undefined ? balanceAfterPlan : Number(payload.paymentAmount);
        const ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
        if (!Number.isFinite(collected) || collected < 0 || collected > balanceAfterPlan || wallet + plan + collected <= 0
          || (deferred && collected <= 0) || (!deferred && collected > 0 && !validMethod(payload.method, ref) && payload.method !== "Membership plan")) return fail("Enter valid checkout payment details.");
        player.balance -= wallet;
        bill.paid += wallet;
        bill.due -= wallet;
        if (wallet > 0) {
          bill.payments.push({ amount: wallet, method: "Wallet", ref: "", t: now, by: actor });
          data.ledger.unshift({ id: payload.offlineIds?.walletLedger || `L${now}`, no: "", t: now, customerId: player.id, type: "debit", amount: -wallet, method: "Session checkout", ref: bill.id, by: actor });
        }
        let planPayments = [];
        if (plan > 0) {
          const planResult = applyPlanBalance(player, plan, now);
          if (!planResult.applied || planResult.remaining > 0) return fail("The membership plan balance changed before checkout. Refresh and try again.");
          planPayments = planResult.payments;
          bill.paid += plan;
          bill.due -= plan;
          bill.payments.push({ amount: plan, method: "Membership plan", ref: planPayments.map((entry) => entry.name).join(", "), t: now, by: actor });
          data.ledger.unshift({ id: payload.offlineIds?.planLedger || `L${now}-plan`, no: "", t: now, customerId: player.id, type: "debit", amount: -plan, method: "Membership plan", ref: bill.id, by: actor });
        }
        if (collected > 0 && deferred) {
          const creditId = payload.offlineIds?.credit || `loan-${bill.id}`;
          data.customerCredits.unshift({ id: creditId, customerId: player.id, description: `${bill.station} · ${bill.game}`, amount: collected, paid: 0, t: now, by: actor, payments: [], sourceSessionId: bill.id });
          bill.creditId = creditId;
        } else if (collected > 0) {
          bill.paid += collected;
          bill.due -= collected;
          bill.payments.push({ amount: collected, method: payload.method, ref, t: now, by: actor });
          data.ledger.unshift({ id: payload.offlineIds?.paymentLedger || `L${now}-checkout`, no: "", t: now, customerId: player.id, type: "session_payment", amount: collected, method: payload.method, ref, sessionId: bill.id, by: actor });
        }
        log(deferred ? "Session added to customer credit" : bill.due > 0 ? "Session bill partially paid" : "Session bill paid", `${player.name} · Rs ${wallet} from wallet${collected ? deferred ? ` · Rs ${collected} added to customer credit` : ` and Rs ${collected} (${payload.method})` : ""}`);
        result = { wallet, plan, collected, deferred, remainingDue: deferred ? 0 : bill.due };
        break;
      }
      case "refund.request": {
        const amount = Number(payload.amount);
        const target = payload.customerId === null ? null : customer(payload.customerId);
        const why = typeof payload.why === "string" ? payload.why.trim() : "";
        if ((payload.customerId !== null && !target) || !validAmount(amount) || !why || why.length > 500 || (target && amount > target.balance)) return fail("Enter a valid refund amount and reason.");
        const refund = { id: payload.offlineIds?.refund || newNumericId(), customerId: target?.id ?? null, amt: amount, why, by: actor, st: "pending", t: now };
        data.refunds.unshift(refund);
        log("Refund request", `Rs ${amount} for ${target?.name || "walk-in"}`);
        result = { refundId: refund.id };
        break;
      }
      case "refund.decide": {
        if (!admin) return fail("Only a branch admin can approve or reject refunds.", 403);
        const refund = data.refunds.find((entry) => sameId(entry.id, payload.refundId));
        if (!refund || refund.st !== "pending" || !["approved", "rejected"].includes(payload.status)) return fail("This refund is no longer pending.", 409);
        refund.st = payload.status;
        if (refund.st === "approved" && refund.customerId !== null) {
          const target = customer(refund.customerId);
          if (!target) return fail("Refund customer could not be found.", 409);
          target.balance += refund.amt;
          data.ledger.unshift({ id: payload.offlineIds?.ledger || `L${now}`, no: "", t: now, customerId: target.id, type: "refund", amount: refund.amt, method: "Refund", ref: refund.why, by: actor });
        }
        log(`Refund ${refund.st}`, `Rs ${refund.amt} · requested by ${refund.by}`);
        break;
      }
      case "shift.close": {
        const openingFloat = Number(payload.openingFloat), counted = Number(payload.counted);
        if (![openingFloat, counted].every((value) => Number.isFinite(value) && value >= 0)) return fail("Enter valid opening float and counted cash totals.");
        const closingEmployee = auth.session.employeeId
          ? data.employees.find((entry) => sameId(entry.id, auth.session.employeeId))
          : null;
        const shiftName = typeof payload.shiftName === "string" && payload.shiftName.trim()
          ? payload.shiftName.trim()
          : closingEmployee?.shiftName || closingEmployee?.shift || "Unassigned";
        const collections = data.ledger.filter((entry) => ["topup", "package", "session_payment", "credit_payment", "cafe_order"].includes(entry.type)
          && entry.method === "Cash" && (admin || entry.by === actor));
        const cashReceived = collections.reduce((sum, entry) => sum + (entry.type === "package" ? entry.paid : entry.amount), 0);
        const expected = openingFloat + cashReceived;
        data.shifts.unshift({ id: payload.offlineIds?.shift || newNumericId(), by: actor, shiftName, t: now, expected, counted });
        log("Shift closed", `${shiftName} · Expected Rs ${expected}, counted Rs ${counted}`);
        result = { expected, counted, difference: counted - expected };
        break;
      }
      case "cash.handover": {
        if (!Array.isArray(data.cashHandovers)) data.cashHandovers = [];
        const requestedIds = payload.entryIds;
        if (!Array.isArray(requestedIds) || !requestedIds.length || requestedIds.length > 50000
          || requestedIds.some((id) => typeof id !== "string" || !id || id.length > 200)
          || new Set(requestedIds).size !== requestedIds.length) {
          return fail("Choose valid cash entries to hand over.");
        }
        const availableCollections = getUnhandedCashEntries(data.ledger, data.cashHandovers, { role, name: actor });
        const requestedSet = new Set(requestedIds);
        const collections = availableCollections.filter((entry) => requestedSet.has(String(entry.id)));
        const amount = collections.reduce((sum, entry) => sum + cashCollectionAmount(entry), 0);
        if (collections.length !== requestedSet.size || !Number.isFinite(amount) || amount <= 0) {
          return fail("Cash records changed before handover. Refresh the page and try again.", 409);
        }
        const recipient = admin ? "Branch safe" : "Branch admin";
        const handover = {
          id: payload.offlineIds?.handover || newNumericId(),
          by: actor,
          role,
          employeeId: auth.session.employeeId || null,
          recipient,
          amount,
          entryIds: collections.map((entry) => String(entry.id)),
          t: now,
        };
        data.cashHandovers.unshift(handover);
        log("Cash handover", `Rs ${amount.toLocaleString()} · ${actor} to ${recipient}`);
        result = { handoverId: handover.id, amount, recipient };
        break;
      }
      case "employee.create": {
        if (!admin) return fail("Only a branch admin can create employee accounts.", 403);
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const username = typeof payload.username === "string" ? payload.username.trim().toLowerCase() : "";
        if (!name || name.length > 120 || !username || username.length > 64 || typeof payload.password !== "string" || payload.password.length < 8) return fail("Enter a valid employee name, username, and password.");
        if (data.accounts.some((entry) => entry.username.toLowerCase() === username)) return fail("That employee username is already in use.", 409);
        const employeeId = newNumericId();
        const accountId = `employee-${employeeId}`;
        data.employees.push({ id: employeeId, name, role: "Cashier", shift: "Unassigned", limit: 300, on: true, tenantId: auth.session.tenantId });
        data.accounts.push({ id: accountId, username, passwordHash: await bcrypt.hash(payload.password, 12), role: "employee", name, tenantId: auth.session.tenantId, employeeId, active: true });
        log("Employee added", name);
        break;
      }
      case "employee.salary.set": {
        if (!admin) return fail("Only a branch admin can manage employee salaries.", 403);
        const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId)
          && String(entry.tenantId) === String(auth.session.tenantId));
        const amount = Number(payload.amount);
        const effectiveMonth = payload.effectiveMonth;
        if (!employee || !validAmount(amount) || !validPayrollMonth(effectiveMonth)) return fail("Enter a valid employee, monthly salary, and effective month.");
        if (!Array.isArray(employee.salaryHistory)) employee.salaryHistory = [];
        const existing = employee.salaryHistory.find((entry) => entry.effectiveMonth === effectiveMonth);
        if (existing) {
          existing.amount = amount;
          existing.t = now;
          existing.by = actor;
        } else {
          employee.salaryHistory.push({ amount, effectiveMonth, t: now, by: actor });
        }
        employee.monthlySalary = amount;
        log("Employee salary updated", `${employee.name} · Rs ${amount} per month from ${effectiveMonth}`);
        break;
      }
      case "shift.profile.create": {
        if (!admin) return fail("Only a branch admin can create shifts.", 403);
        const name = typeof payload.name === "string" ? payload.name.trim() : "";
        const username = typeof payload.username === "string" ? payload.username.trim().toLowerCase() : "";
        if (!name || name.length > 80 || (username && (username.length > 64 || !/^[a-z0-9._-]+$/.test(username))))
          return fail("Enter a valid shift name and username.");
        if (data.shiftProfiles.some((entry) => entry.name.toLowerCase() === name.toLowerCase()
          || (username && entry.username && entry.username.toLowerCase() === username)))
          return fail("That shift name or username is already in use.", 409);
        const profile = { id: payload.offlineIds?.shiftProfile || `shift-${newNumericId()}`, name, username, on: true };
        data.shiftProfiles.push(profile);
        log("Shift created", `${name}${username ? ` · ${username}` : ""}`);
        result = profile;
        break;
      }
      case "employee.shift.assign": {
        if (!admin) return fail("Only a branch admin can assign shifts.", 403);
        const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId)
          && String(entry.tenantId) === String(auth.session.tenantId));
        const profile = payload.shiftId
          ? data.shiftProfiles.find((entry) => sameId(entry.id, payload.shiftId) && entry.on)
          : null;
        if (!employee || (payload.shiftId && !profile)) return fail("Choose a valid employee and shift.");
        employee.shiftId = profile?.id || null;
        employee.shiftName = profile?.name || "Unassigned";
        employee.shift = employee.shiftName;
        log("Employee shift assigned", `${employee.name} · ${employee.shiftName}`);
        break;
      }
      case "payroll.advance.create":
      case "payroll.salary.pay": {
        if (!admin) return fail("Only a branch admin can record salary payments.", 403);
        const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId)
          && String(entry.tenantId) === String(auth.session.tenantId));
        const amount = Number(payload.amount);
        const month = payload.month;
        const method = payload.method;
        const ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
        const note = typeof payload.note === "string" ? payload.note.trim() : "";
        const type = body.action === "payroll.advance.create" ? "advance" : "salary";
        const summary = employee && validPayrollMonth(month) ? payrollSummary(employee, month, data.payroll) : null;
        if (!employee || !summary) return fail("Employee or payroll period could not be found.");
        if (!validAmount(amount) || amount > summary.remaining) return fail("Amount must be within the employee's remaining salary for this month.");
        if (!validMethod(method, ref) || note.length > 300) return fail("Check the payment method, reference, and note.");
        const payment = {
          id: payload.offlineIds?.payroll || newNumericId(), employeeId: employee.id, month, type,
          amount, method, ref, note, t: now, by: actor,
        };
        data.payroll.unshift(payment);
        log(type === "advance" ? "Salary advance recorded" : "Salary paid", `${employee.name} · Rs ${amount} · ${month}`);
        result = { paymentId: payment.id, remaining: summary.remaining - amount };
        break;
      }
      case "employee.toggle": {
        if (!admin) return fail("Only a branch admin can update employees.", 403);
        const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId));
        if (!employee) return fail("Employee could not be found.", 404);
        employee.on = !employee.on;
        const account = data.accounts.find((entry) => sameId(entry.employeeId, employee.id));
        if (account) account.active = employee.on;
        log(employee.on ? "Employee activated" : "Employee deactivated", employee.name);
        break;
      }
      default:
        return fail("That branch command is not supported.");
    }

    branch.markModified("data");
    if (operationId) {
      if (!branch.operationReceipts) branch.operationReceipts = [];
      branch.operationReceipts.push({ operationId, result: {} });
    }
    await branch.save();
    return NextResponse.json({
      data: publicData(branch.data),
      version: branch.__v || 0,
      result,
      serverTime: Date.now(),
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error?.name === "VersionError") return fail("Branch data changed in another session. Refresh and try again.", 409);
    console.error("Branch command failed:", error?.name || "UnknownError");
    return fail("Could not save this change to MongoDB.", 503);
  }
}
