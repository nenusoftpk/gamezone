import { cost, gameRates, isActiveMember, MEMBERSHIP_DAYS, RATES } from "@/lib/billing";
import { cashCollectionAmount, getUnhandedCashEntries } from "@/lib/cash-handover";
import { payrollSummary, validPayrollMonth } from "@/lib/payroll";
import { STATION_LIMIT_REACHED_MESSAGE } from "@/lib/station-limits";
import { applyPlanBalance, planBalance } from "@/lib/membership-plans";

const METHODS = ["Cash", "Easypaisa", "JazzCash", "Bank transfer", "Online payment gateway"];
const digits = (value) => String(value || "").replace(/\D/g, "");
const sameId = (left, right) => String(left) === String(right);
const validAmount = (value) => Number.isFinite(value) && value > 0;
const validMethod = (method, ref) => METHODS.includes(method) && (method === "Cash" || (typeof ref === "string" && !!ref.trim()));
const numericId = () => Date.now() * 1000 + Math.floor(Math.random() * 1000);
const uniqueId = (prefix) => `${prefix}-${crypto.randomUUID()}`;
const nextReceiptNo = (ledger) => {
  const maximum = ledger.reduce((value, entry) => {
    const number = Number(String(entry.no || "").replace(/\D/g, ""));
    return Number.isFinite(number) ? Math.max(value, number) : value;
  }, 1000);
  return `R-${maximum + 1}`;
};
const reject = (message) => { throw new Error(message); };

export function prepareOfflinePayload(action, payload) {
  const next = structuredClone(payload);
  const keys = {
    "wallet.topup": ["ledger"],
    "package.sell": ["ledger"],
    "package.create": ["package"],
    "customer.create": ["customer"],
    "expense.create": ["expense"],
    "credit.repay": ["ledger"],
    "cafe.order.create": ["order", "ledger"],
    "station.create": ["station"],
    "session.end": ["session", "ledger"],
    "session.checkout": ["credit", "walletLedger", "paymentLedger", "planLedger"],
    "refund.request": ["refund"],
    "refund.decide": ["ledger"],
    "shift.close": ["shift"],
    "cash.handover": ["handover"],
    "payroll.advance.create": ["payroll"],
    "payroll.salary.pay": ["payroll"],
    "shift.profile.create": ["shiftProfile"],
  }[action] || [];
  const offlineIds = { ...(next.offlineIds || {}) };
  for (const key of keys) {
    if (offlineIds[key] !== undefined) continue;
    offlineIds[key] = ["customer", "expense", "station", "refund", "shift", "handover"].includes(key)
      ? numericId()
      : uniqueId(key);
  }
  if (keys.length) next.offlineIds = offlineIds;
  return next;
}

export function applyOfflineCommand(source, action, payload, user, now) {
  const data = structuredClone(source);
  const role = user.role;
  const admin = role === "admin";
  const actor = user.name;
  const ids = payload.offlineIds || {};
  const customer = (id) => data.customers.find((entry) => sameId(entry.id, id));
  const station = (id) => data.stations.find((entry) => sameId(entry.id, id));
  const session = (id) => data.sessions.find((entry) => sameId(entry.id, id));
  const credit = (id) => data.customerCredits.find((entry) => sameId(entry.id, id));
  const log = (name, details) => data.audit.unshift([name, actor, details, now]);
  const finish = (result = true) => ({ data, result });

  if (!Array.isArray(data.customerCredits)) data.customerCredits = [];
  if (!Array.isArray(data.cashHandovers)) data.cashHandovers = [];
  if (!Array.isArray(data.payroll)) data.payroll = [];
  if (!Array.isArray(data.shiftProfiles)) data.shiftProfiles = [];
  if (!Array.isArray(data.audit)) data.audit = [];

  switch (action) {
    case "wallet.topup": {
      const target = customer(payload.customerId), amount = Number(payload.amount);
      if (!target || !isActiveMember(target, now) || !validAmount(amount) || !validMethod(payload.method, payload.ref)) reject("Only active members can top up. Check the customer, amount, and payment details.");
      const no = nextReceiptNo(data.ledger);
      target.balance += amount;
      data.ledger.unshift({ id: ids.ledger, no, t: now, customerId: target.id, type: "topup", amount, method: payload.method, ref: String(payload.ref || "").trim(), by: actor });
      log("Top-up", `Added Rs ${amount.toLocaleString()} to ${target.name} (${payload.method})`);
      return finish({ no });
    }
    case "package.sell": {
      const target = customer(payload.customerId);
      const pack = data.packages.find((entry) => entry.id === payload.packageId && entry.on);
      if (!target || !pack || !METHODS.includes(payload.method)) reject("Choose a valid customer, active package, and payment method.");
      const ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
      if (payload.method !== "Cash" && !ref) reject("Enter a transaction reference for the payment.");
      const amount = Math.round((pack.min / 60) * RATES.Standard);
      const no = nextReceiptNo(data.ledger);
      target.balance += amount;
      if (!Array.isArray(target.membershipPlans)) target.membershipPlans = [];
      target.membershipPlans.push({
        id: `plan-${now}-${ids.ledger}`,
        packageId: pack.id,
        name: pack.n,
        remainingMinutes: pack.min,
        remainingValue: amount,
        purchasedAt: now,
        expiresAt: now + pack.days * 86400000,
      });
      data.ledger.unshift({ id: ids.ledger, no, t: now, customerId: target.id, type: "package", amount, paid: pack.price, method: payload.method, ref: ref || pack.n, by: actor });
      log("Package sale", `${pack.n} sold to ${target.name} for Rs ${pack.price}`);
      return finish({ no, credit: amount, package: pack });
    }
    case "package.create": {
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const minutes = Number(payload.minutes), price = Number(payload.price), days = Number(payload.days);
      if (!admin || !name || name.length > 80 || !Number.isInteger(minutes) || minutes < 1 || minutes > 10080
        || !validAmount(price) || !Number.isInteger(days) || days < 1 || days > 3650
        || data.packages.some((entry) => entry.n.toLowerCase() === name.toLowerCase())) reject("Enter valid package details and a unique name.");
      const pack = { id: ids.package, n: name, min: minutes, price, days, on: true };
      data.packages.push(pack);
      log("Package created", `${name} · ${minutes} minutes · Rs ${price}`);
      return finish({ package: pack });
    }
    case "package.update": {
      const pack = data.packages.find((entry) => entry.id === payload.packageId), patch = payload.patch || {};
      const name = typeof patch.name === "string" ? patch.name.trim() : "";
      const minutes = Number(patch.minutes), price = Number(patch.price), days = Number(patch.days);
      if (!admin || !pack || !name || name.length > 80 || !Number.isInteger(minutes) || minutes < 1 || minutes > 10080
        || !validAmount(price) || !Number.isInteger(days) || days < 1 || days > 3650
        || data.packages.some((entry) => entry.id !== pack.id && entry.n.toLowerCase() === name.toLowerCase())) reject("Enter valid package details and a unique name.");
      Object.assign(pack, { n: name, min: minutes, price, days });
      log("Package updated", `${name} · ${minutes} minutes · Rs ${price}`);
      return finish();
    }
    case "package.toggle": {
      const pack = data.packages.find((entry) => entry.id === payload.packageId);
      if (!admin || !pack) reject("Package could not be found.");
      pack.on = !pack.on;
      log(pack.on ? "Package activated" : "Package deactivated", pack.n);
      return finish();
    }
    case "package.delete": {
      const index = data.packages.findIndex((entry) => entry.id === payload.packageId);
      if (!admin || index < 0) reject("Package could not be found.");
      const [pack] = data.packages.splice(index, 1);
      log("Package deleted", pack.n);
      return finish();
    }
    case "customer.create": {
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
      const username = digits(phone);
      if (!name || name.length > 120 || username.length < 4) reject("Enter a customer name and phone number with at least four digits.");
      if (data.customers.some((entry) => entry.username === username || digits(entry.phone) === username)) reject("That phone number is already in use.");
      const password = username.slice(-4);
      data.customers.push({ id: ids.customer, name, phone, balance: 0, username });
      log("New customer", name);
      return finish({ credentials: { username, password } });
    }
    case "customer.update": {
      const target = customer(payload.customerId);
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const phone = typeof payload.phone === "string" ? payload.phone.trim() : "";
      const username = digits(phone);
      if (!admin || !target || !name || name.length > 120) reject("Enter a valid customer name.");
      if (phone && username.length < 4) reject("Enter a valid phone number or leave it blank.");
      if (username && data.customers.some((entry) => !sameId(entry.id, target.id) && (entry.username === username || digits(entry.phone) === username))) reject("That phone number is already in use.");
      const previousName = target.name;
      target.name = name;
      target.phone = phone || "—";
      if (username) target.username = username;
      else delete target.username;
      log("Customer updated", `${previousName} → ${name}`);
      return finish();
    }
    case "customer.delete": {
      const target = customer(payload.customerId);
      if (!admin || !target) reject("Customer could not be found.");
      data.stations.forEach((entry) => { if (sameId(entry.active?.customerId, target.id)) entry.active = null; });
      for (const key of ["customers", "sessions", "ledger", "customerCredits", "refunds", "cafeOrders"]) {
        data[key] = data[key].filter((entry) => !sameId(entry.customerId, target.id));
      }
      log("Customer deleted", `${target.name} · linked customer records removed`);
      return finish();
    }
    case "customer.membership.renew": {
      const target = customer(payload.customerId);
      if (!admin || !target) reject("Customer could not be found.");
      target.membershipExpiresAt = Math.max(now, Number.isFinite(target.membershipExpiresAt) ? target.membershipExpiresAt : now) + MEMBERSHIP_DAYS * 86400000;
      log("Membership renewed", `${target.name} · valid until ${new Date(target.membershipExpiresAt).toLocaleDateString("en-GB")}`);
      return finish({ membershipExpiresAt: target.membershipExpiresAt });
    }
    case "expense.create": {
      const description = typeof payload.description === "string" ? payload.description.trim() : "";
      const amount = Number(payload.amount), category = typeof payload.category === "string" ? payload.category.trim() : "";
      if (!description || description.length > 300 || !category || category.length > 80 || !validAmount(amount)) reject("Enter a valid expense category, description, and amount.");
      data.expenses.unshift({ id: ids.expense, category, description, amount, t: now, by: actor, recordedRole: role });
      log("Expense recorded", `${category} · Rs ${amount} · ${description}`);
      return finish();
    }
    case "credit.repay": {
      const target = credit(payload.creditId), amount = Number(payload.amount), ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
      if (!target || !validAmount(amount) || amount > target.amount - target.paid || !validMethod(payload.method, ref)) reject("Check the outstanding credit amount and payment details.");
      const relatedCustomer = customer(target.customerId);
      if (!relatedCustomer) reject("Customer could not be found.");
      target.paid += amount;
      target.payments.push({ amount, method: payload.method, ref, t: now, by: actor });
      data.ledger.unshift({ id: ids.ledger, no: "", t: now, customerId: target.customerId, type: "credit_payment", amount, method: payload.method, ref, creditId: target.id, by: actor });
      if (target.sourceSessionId) {
        const bill = session(target.sourceSessionId);
        if (bill) {
          bill.paid += amount;
          bill.due = Math.max(0, bill.due - amount);
          bill.payments.push({ amount, method: payload.method, ref, t: now, by: actor });
        }
      }
      log("Customer credit repayment", `${relatedCustomer.name} · Rs ${amount} (${payload.method})`);
      return finish();
    }
    case "inventory.equipment.create": {
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const category = typeof payload.category === "string" ? payload.category.trim() : "";
      const total = Number(payload.total);
      if (!admin || !name || !category || !Number.isInteger(total) || total < 1 || data.equipment.some((entry) => entry.n.toLowerCase() === name.toLowerCase())) reject("Enter valid equipment details and a unique name.");
      data.equipment.push({ n: name, c: category, total, use: 0, repair: 0 });
      log("Equipment added", `${name} · ${total}`);
      return finish();
    }
    case "inventory.equipment.repair": {
      const item = data.equipment.find((entry) => entry.n === payload.name), delta = Number(payload.delta);
      if (!admin || !item || ![-1, 1].includes(delta) || item.repair + delta < 0 || item.use + item.repair + delta > item.total) reject("The equipment repair count cannot be changed.");
      item.repair += delta;
      log("Equipment repair count changed", `${item.n} · ${item.repair} in repair`);
      return finish();
    }
    case "inventory.game.create": {
      const title = typeof payload.title === "string" ? payload.title.trim() : "";
      const genre = typeof payload.genre === "string" ? payload.genre.trim() : "";
      const rating = typeof payload.rating === "string" ? payload.rating.trim() : "";
      const players = typeof payload.players === "string" ? payload.players.trim() : "";
      const consoles = Number(payload.consoles);
      if (!admin || !title || !genre || !rating || !players || !Number.isInteger(consoles) || consoles < 1 || data.gamesLibrary.some((entry) => entry.t.toLowerCase() === title.toLowerCase())) reject("Enter valid game details and a unique title.");
      data.gamesLibrary.push({ t: title, g: genre, r: rating, p: players, n: consoles });
      log("Game added to library", `${title} · ${consoles} consoles`);
      return finish();
    }
    case "inventory.game.offer.update": {
      const title = typeof payload.title === "string" ? payload.title.trim() : "";
      const offerRates = payload.offerRates, allowed = ["perMinute", "per30Minutes", "perHour"];
      const game = data.gamesLibrary.find((entry) => entry.t.toLowerCase() === title.toLowerCase());
      if (!admin || !game || !offerRates || typeof offerRates !== "object" || Array.isArray(offerRates)
        || Object.keys(offerRates).some((unit) => !allowed.includes(unit))
        || Object.values(offerRates).some((rate) => rate !== null && (!Number.isFinite(rate) || rate <= 0))) reject("Enter valid offer rates for a game in the library.");
      game.offerRates = Object.fromEntries(allowed
        .filter((unit) => Number.isFinite(offerRates[unit]) && offerRates[unit] > 0)
        .map((unit) => [unit, offerRates[unit]]));
      if (!Object.keys(game.offerRates).length) delete game.offerRates;
      const summary = Object.entries(game.offerRates || {}).map(([unit, rate]) => `${rate} ${unit}`).join(", ") || "offers removed";
      log("Game offer updated", `${game.t} · ${summary}`);
      return finish();
    }
    case "cafe.stock.create": {
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const quantity = Number(payload.quantity), min = Number(payload.min), price = Number(payload.price);
      if (!admin || !name || !Number.isInteger(quantity) || quantity < 0 || !Number.isInteger(min) || min < 0 || !validAmount(price) || data.cafeStock.some((entry) => entry.n.toLowerCase() === name.toLowerCase())) reject("Enter valid cafe stock details and a unique name.");
      data.cafeStock.push({ n: name, q: quantity, min, price });
      log("Cafe stock item added", `${name} · ${quantity}`);
      return finish();
    }
    case "cafe.stock.adjust": {
      const item = data.cafeStock.find((entry) => entry.n === payload.name), delta = Number(payload.delta);
      if (!admin || !item || !Number.isInteger(delta) || delta === 0 || item.q + delta < 0) reject("The cafe stock quantity cannot be changed.");
      item.q += delta;
      log("Cafe stock adjusted", `${item.n} · ${delta > 0 ? "+" : ""}${delta} · ${item.q} in stock`);
      return finish();
    }
    case "cafe.order.create": {
      if (!Array.isArray(payload.items) || !payload.items.length || !validMethod(payload.method, payload.ref)) reject("Enter valid order items and payment details.");
      const customerId = payload.customerId === null ? null : payload.customerId;
      if (customerId !== null && !customer(customerId)) reject("Customer could not be found.");
      const seen = new Set();
      const items = payload.items.map((entry) => {
        if (!entry || typeof entry.name !== "string" || !Number.isInteger(entry.quantity) || entry.quantity < 1 || seen.has(entry.name)) return null;
        seen.add(entry.name);
        const stock = data.cafeStock.find((item) => item.n === entry.name);
        if (!stock || stock.q < entry.quantity) return null;
        return { name: stock.n, quantity: entry.quantity, price: stock.price };
      });
      if (items.some((entry) => !entry)) reject("Some cafe items are unavailable in the requested quantities.");
      const total = items.reduce((sum, entry) => sum + entry.price * entry.quantity, 0);
      const orderId = ids.order;
      items.forEach((entry) => { data.cafeStock.find((stock) => stock.n === entry.name).q -= entry.quantity; });
      data.cafeOrders.unshift({ id: orderId, customerId, items, total, method: payload.method, ref: String(payload.ref || "").trim(), by: actor, t: now });
      data.ledger.unshift({ id: ids.ledger, no: "", t: now, customerId, type: "cafe_order", amount: total, method: payload.method, ref: String(payload.ref || "").trim(), orderId, by: actor });
      log("Cafe order", `${customerId === null ? "Walk-in" : customer(customerId).name} · Rs ${total} (${payload.method})`);
      return finish({ orderId, total });
    }
    case "station.create": {
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const room = typeof payload.room === "string" ? payload.room.trim() : "";
      const model = typeof payload.model === "string" ? payload.model.trim() : "";
      const rates = payload.rates || {};
      if (!admin) reject("Only a branch admin can add stations.");
      if (!Number.isSafeInteger(user.stationLimit) || user.stationLimit < 1) reject("Connect to the internet to verify your station limit before adding a station.");
      if (data.stations.length >= user.stationLimit) reject(STATION_LIMIT_REACHED_MESSAGE);
      if (!name || !room || !model || [rates.perMinute, rates.per30Minutes, rates.perHour].some((rate) => !Number.isFinite(rate) || rate <= 0)
        || data.stations.some((entry) => entry.name.toLowerCase() === name.toLowerCase())) reject("Enter valid station details, positive rates, and a unique name.");
      data.stations.push({ id: ids.station, name, room, model, plan: "Standard", status: "ok", powerDesired: false, active: null, ratePerMinute: rates.perMinute, ratePer30Minutes: rates.per30Minutes, ratePerHour: rates.perHour });
      log("Station added", `${name} · ${room}`);
      return finish();
    }
    case "station.update": {
      const target = station(payload.stationId), patch = payload.patch;
      const allowed = ["status", "ratePerMinute", "ratePer30Minutes", "ratePerHour"];
      if (!admin || !target || !patch || typeof patch !== "object" || Array.isArray(patch)
        || Object.keys(patch).some((key) => !allowed.includes(key))
        || (patch.status !== undefined && !["ok", "maintenance"].includes(patch.status))
        || [patch.ratePerMinute, patch.ratePer30Minutes, patch.ratePerHour].some((rate) => rate !== undefined && (!Number.isFinite(rate) || rate <= 0))
        || (patch.status !== undefined && target.active)) reject("The station update contains invalid values.");
      Object.assign(target, patch);
      log("Station updated", `${target.name} · rates or status`);
      return finish();
    }
    case "station.delete": {
      const target = station(payload.stationId);
      if (!admin || !target) reject("Station could not be found.");
      if (target.active) reject("End the running session before deleting this station.");
      data.stations = data.stations.filter((entry) => !sameId(entry.id, target.id));
      log("Station deleted", `${target.name} · ${target.room} · ${target.model}`);
      return finish();
    }
    case "session.start": {
      const target = station(payload.stationId), player = customer(payload.customerId);
      if (!target || !player || target.active || target.status !== "ok"
        || typeof payload.game !== "string" || !payload.game.trim() || payload.game.length > 120
        || !Number.isInteger(Number(payload.players)) || Number(payload.players) < 1 || Number(payload.players) > 4
        || !["wallet", "checkout"].includes(payload.billingMode) || !["minute", "half_hour", "hour"].includes(payload.rateUnit)) reject("This session cannot be started with the selected details.");
      const game = data.gamesLibrary.find((entry) => entry.t === payload.game.trim());
      const rates = gameRates(target, game, player, now);
      target.active = {
        customerId: player.id, game: payload.game.trim(), players: Number(payload.players), billingMode: payload.billingMode,
        rateUnit: payload.rateUnit, by: actor, rate: rates.perHour, ratePerMinute: rates.perMinute,
        ratePer30Minutes: rates.per30Minutes, ratePerHour: rates.perHour, t0: now, pausedMs: 0, pausedAt: 0,
      };
      target.powerDesired = true;
      log("Session start", `${target.name} · ${payload.game.trim()} · ${player.name}`);
      return finish();
    }
    case "session.pause": {
      const target = station(payload.stationId), active = target?.active;
      if (!active) reject("There is no active session at this station.");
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
      return finish();
    }
    case "session.move": {
      const from = station(payload.fromStationId), to = station(payload.toStationId);
      if (!from?.active || !to || to.active || to.status !== "ok") reject("The session cannot be moved to that station.");
      to.active = from.active;
      from.active = null;
      to.powerDesired = !to.active.pausedAt;
      from.powerDesired = false;
      log("Station switch", `${from.name} → ${to.name}`);
      return finish();
    }
    case "session.customer.update": {
      const target = station(payload.stationId), nextCustomer = customer(payload.customerId);
      if (!admin || !target?.active || !nextCustomer) reject("Choose a valid running session and customer.");
      const previous = customer(target.active.customerId);
      target.active.customerId = nextCustomer.id;
      log("Session customer changed", `${target.name} · ${previous?.name || "Unknown"} → ${nextCustomer.name}`);
      return finish();
    }
    case "session.end": {
      const target = station(payload.stationId), active = target?.active;
      if (!active) reject("There is no active session at this station.");
      const player = customer(active.customerId);
      if (!player) reject("Session customer could not be found.");
      const amount = Math.round(cost(active, now));
      const walletPaid = Math.min(player.balance, amount), due = amount - walletPaid;
      player.balance -= walletPaid;
      const billId = ids.session;
      data.sessions.unshift({
        id: billId, customerId: player.id, game: active.game, players: active.players, rateUnit: active.rateUnit || "minute",
        station: target.name, minutes: Math.round(((active.pausedAt || now) - active.t0 - active.pausedMs) / 60000),
        amount, paid: walletPaid, due, payments: [], billingMode: active.billingMode || "wallet", by: active.by || actor, t: now,
      });
      if (walletPaid > 0) data.ledger.unshift({ id: ids.ledger, no: "", t: now, customerId: player.id, type: "debit", amount: -walletPaid, method: target.name, ref: "", by: actor });
      log("Session end", `${target.name} · ${player.name} · Rs ${amount}${due ? ` · Rs ${due} due at checkout` : ""}`);
      target.active = null;
      target.powerDesired = false;
      return finish({ amount, walletPaid, due, billId });
    }
    case "session.checkout": {
      const bill = session(payload.sessionId);
      if (!bill || bill.creditId || bill.due <= 0) reject("This bill is no longer available for checkout.");
      const player = customer(bill.customerId);
      if (!player) reject("Customer could not be found.");
      const maxWallet = Math.min(player.balance, bill.due);
      const wallet = payload.walletAmount === undefined ? maxWallet : Number(payload.walletAmount);
      if (!Number.isFinite(wallet) || wallet < 0 || wallet > maxWallet) reject("Enter a wallet amount within the available balance and bill due.");
      const balanceAfterWallet = bill.due - wallet;
      const maxPlan = planBalance(player, now);
      const plan = payload.planAmount === undefined
        ? (payload.method === "Membership plan" ? Math.min(maxPlan, balanceAfterWallet) : 0)
        : Number(payload.planAmount);
      if (!Number.isFinite(plan) || plan < 0 || plan > maxPlan || plan > balanceAfterWallet) reject("Enter a membership plan amount within the available plan balance and bill due.");
      const balanceAfterPlan = balanceAfterWallet - plan;
      const deferred = payload.deferToCredit === true;
      const collected = deferred ? balanceAfterPlan : payload.paymentAmount === undefined ? balanceAfterPlan : Number(payload.paymentAmount);
      const ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
      if (!Number.isFinite(collected) || collected < 0 || collected > balanceAfterPlan || wallet + plan + collected <= 0
        || (deferred && collected <= 0) || (!deferred && collected > 0 && !validMethod(payload.method, ref) && payload.method !== "Membership plan")) reject("Enter valid checkout payment details.");
      player.balance -= wallet;
      bill.paid += wallet;
      bill.due -= wallet;
      if (wallet > 0) {
        bill.payments.push({ amount: wallet, method: "Wallet", ref: "", t: now, by: actor });
        data.ledger.unshift({ id: ids.walletLedger, no: "", t: now, customerId: player.id, type: "debit", amount: -wallet, method: "Session checkout", ref: bill.id, by: actor });
      }
      if (plan > 0) {
        const planResult = applyPlanBalance(player, plan, now);
        if (!planResult.applied || planResult.remaining > 0) reject("The membership plan balance changed before checkout. Refresh and try again.");
        bill.paid += plan;
        bill.due -= plan;
        bill.payments.push({ amount: plan, method: "Membership plan", ref: planResult.payments.map((entry) => entry.name).join(", "), t: now, by: actor });
        data.ledger.unshift({ id: ids.planLedger, no: "", t: now, customerId: player.id, type: "debit", amount: -plan, method: "Membership plan", ref: bill.id, by: actor });
      }
      if (collected > 0 && deferred) {
        const creditId = ids.credit || `loan-${bill.id}`;
        data.customerCredits.unshift({ id: creditId, customerId: player.id, description: `${bill.station} · ${bill.game}`, amount: collected, paid: 0, t: now, by: actor, payments: [], sourceSessionId: bill.id });
        bill.creditId = creditId;
      } else if (collected > 0) {
        bill.paid += collected;
        bill.due -= collected;
        bill.payments.push({ amount: collected, method: payload.method, ref, t: now, by: actor });
        data.ledger.unshift({ id: ids.paymentLedger, no: "", t: now, customerId: player.id, type: "session_payment", amount: collected, method: payload.method, ref, sessionId: bill.id, by: actor });
      }
      log(deferred ? "Session added to customer credit" : bill.due > 0 ? "Session bill partially paid" : "Session bill paid", `${player.name} · Rs ${wallet} from wallet${collected ? deferred ? ` · Rs ${collected} added to customer credit` : ` and Rs ${collected} (${payload.method})` : ""}`);
      return finish({ wallet, plan, collected, deferred, remainingDue: deferred ? 0 : bill.due });
    }
    case "refund.request": {
      const amount = Number(payload.amount), target = payload.customerId === null ? null : customer(payload.customerId);
      const why = typeof payload.why === "string" ? payload.why.trim() : "";
      if ((payload.customerId !== null && !target) || !validAmount(amount) || !why || why.length > 500 || (target && amount > target.balance)) reject("Enter a valid refund amount and reason.");
      const refund = { id: ids.refund, customerId: target?.id ?? null, amt: amount, why, by: actor, st: "pending", t: now };
      data.refunds.unshift(refund);
      log("Refund request", `Rs ${amount} for ${target?.name || "walk-in"}`);
      return finish({ refundId: refund.id });
    }
    case "refund.decide": {
      const refund = data.refunds.find((entry) => sameId(entry.id, payload.refundId));
      if (!admin || !refund || refund.st !== "pending" || !["approved", "rejected"].includes(payload.status)) reject("This refund is no longer pending.");
      refund.st = payload.status;
      if (refund.st === "approved" && refund.customerId !== null) {
        const target = customer(refund.customerId);
        if (!target) reject("Refund customer could not be found.");
        target.balance += refund.amt;
        data.ledger.unshift({ id: ids.ledger, no: "", t: now, customerId: target.id, type: "refund", amount: refund.amt, method: "Refund", ref: refund.why, by: actor });
      }
      log(`Refund ${refund.st}`, `Rs ${refund.amt} · requested by ${refund.by}`);
      return finish();
    }
    case "shift.close": {
      const openingFloat = Number(payload.openingFloat), counted = Number(payload.counted);
      if (![openingFloat, counted].every((value) => Number.isFinite(value) && value >= 0)) reject("Enter valid opening float and counted cash totals.");
      const closingEmployee = user.employeeId
        ? data.employees.find((entry) => sameId(entry.id, user.employeeId))
        : null;
      const shiftName = typeof payload.shiftName === "string" && payload.shiftName.trim()
        ? payload.shiftName.trim()
        : closingEmployee?.shiftName || closingEmployee?.shift || "Unassigned";
      const collections = data.ledger.filter((entry) => ["topup", "package", "session_payment", "credit_payment", "cafe_order"].includes(entry.type)
        && entry.method === "Cash" && (admin || entry.by === actor));
      const cashReceived = collections.reduce((sum, entry) => sum + (entry.type === "package" ? entry.paid : entry.amount), 0);
      const expected = openingFloat + cashReceived;
      data.shifts.unshift({ id: ids.shift, by: actor, shiftName, t: now, expected, counted });
      log("Shift closed", `${shiftName} · Expected Rs ${expected}, counted Rs ${counted}`);
      return finish({ expected, counted, difference: counted - expected });
    }
    case "cash.handover": {
      const requestedIds = payload.entryIds;
      if (!Array.isArray(requestedIds) || !requestedIds.length || requestedIds.length > 50000
        || requestedIds.some((id) => typeof id !== "string" || !id || id.length > 200)
        || new Set(requestedIds).size !== requestedIds.length) reject("Choose valid cash entries to hand over.");
      const available = getUnhandedCashEntries(data.ledger, data.cashHandovers, user);
      const requested = new Set(requestedIds);
      const collections = available.filter((entry) => requested.has(String(entry.id)));
      const amount = collections.reduce((sum, entry) => sum + cashCollectionAmount(entry), 0);
      if (collections.length !== requested.size || !Number.isFinite(amount) || amount <= 0) reject("Cash records changed before handover. Refresh the page and try again.");
      const recipient = admin ? "Branch safe" : "Branch admin";
      const handover = {
        id: ids.handover, by: actor, role, employeeId: user.employeeId || null, recipient, amount,
        entryIds: collections.map((entry) => String(entry.id)), t: now,
      };
      data.cashHandovers.unshift(handover);
      log("Cash handover", `Rs ${amount.toLocaleString()} · ${actor} to ${recipient}`);
      return finish({ handoverId: handover.id, amount, recipient });
    }
    case "employee.toggle": {
      const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId));
      if (!admin || !employee) reject("Employee could not be found.");
      employee.on = !employee.on;
      const account = data.accounts.find((entry) => sameId(entry.employeeId, employee.id));
      if (account) account.active = employee.on;
      log(employee.on ? "Employee activated" : "Employee deactivated", employee.name);
      return finish();
    }
    case "employee.salary.set": {
      const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId)
        && String(entry.tenantId) === String(user.tenantId));
      const amount = Number(payload.amount), effectiveMonth = payload.effectiveMonth;
      if (!admin || !employee || !validAmount(amount) || !validPayrollMonth(effectiveMonth)) reject("Enter a valid employee, monthly salary, and effective month.");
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
      return finish();
    }
    case "shift.profile.create": {
      const name = typeof payload.name === "string" ? payload.name.trim() : "";
      const username = typeof payload.username === "string" ? payload.username.trim().toLowerCase() : "";
      if (!admin || !name || name.length > 80 || (username && (username.length > 64 || !/^[a-z0-9._-]+$/.test(username))))
        reject("Enter a valid shift name and username.");
      if (data.shiftProfiles.some((entry) => entry.name.toLowerCase() === name.toLowerCase()
        || (username && entry.username && entry.username.toLowerCase() === username)))
        reject("That shift name or username is already in use.");
      const profile = { id: ids.shiftProfile, name, username, on: true };
      data.shiftProfiles.push(profile);
      log("Shift created", `${name}${username ? ` · ${username}` : ""}`);
      return finish(profile);
    }
    case "employee.shift.assign": {
      const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId)
        && String(entry.tenantId) === String(user.tenantId));
      const profile = payload.shiftId
        ? data.shiftProfiles.find((entry) => sameId(entry.id, payload.shiftId) && entry.on)
        : null;
      if (!admin || !employee || (payload.shiftId && !profile)) reject("Choose a valid employee and shift.");
      employee.shiftId = profile?.id || null;
      employee.shiftName = profile?.name || "Unassigned";
      employee.shift = employee.shiftName;
      log("Employee shift assigned", `${employee.name} · ${employee.shiftName}`);
      return finish();
    }
    case "payroll.advance.create":
    case "payroll.salary.pay": {
      const employee = data.employees.find((entry) => sameId(entry.id, payload.employeeId)
        && String(entry.tenantId) === String(user.tenantId));
      const amount = Number(payload.amount), month = payload.month;
      const method = payload.method, ref = typeof payload.ref === "string" ? payload.ref.trim() : "";
      const note = typeof payload.note === "string" ? payload.note.trim() : "";
      const type = action === "payroll.advance.create" ? "advance" : "salary";
      const summary = employee && validPayrollMonth(month) ? payrollSummary(employee, month, data.payroll) : null;
      if (!admin || !employee || !summary) reject("Employee or payroll period could not be found.");
      if (!validAmount(amount) || amount > summary.remaining) reject("Amount must be within the employee's remaining salary for this month.");
      if (!validMethod(method, ref) || note.length > 300) reject("Check the payment method, reference, and note.");
      const payment = {
        id: ids.payroll, employeeId: employee.id, month, type, amount, method, ref, note, t: now, by: actor,
      };
      data.payroll.unshift(payment);
      log(type === "advance" ? "Salary advance recorded" : "Salary paid", `${employee.name} · Rs ${amount} · ${month}`);
      return finish({ paymentId: payment.id, remaining: summary.remaining - amount });
    }
    default:
      reject("This action cannot be performed offline.");
  }
}
