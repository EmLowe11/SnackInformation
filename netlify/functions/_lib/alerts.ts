// Price-drop detection and alert records (`alerts` store, `a/{isoTime}-{productId}`).
//
// A new CONFIRMED price for a favorite (a `watch` record with an alert rule) can raise an
// alert. The rules are exact integer comparisons on cost per unit (hundredths of a cent):
//   below  the new cost is at or under `alertBelowHc`, and the price fell at that store
//          (or the store has no earlier price)
//   drop   the new cost is at least `alertDropBps` basis points under the previous best
//          cost over all stores
// A favorite with no rule (both null) raises no alerts: it is only a favorite/restock item.
// Agent leads never raise alerts: they are not prices until the owner confirms them.
//
// Alert records are the `Alert` type in types.ts: numbers and plain text only. Wording and
// the push payload belong to Jade and Kai. Profit in the alert (D13) uses the default machine.
import type { StoredDeal } from "./catalog.ts";
import { findMachine, machineDivisor, machineFees, profitPerItem } from "./money.ts";
import { type BlobStoreLike, moneySettings, pickMachineId } from "./settings.ts";
import type { Alert, Product, Settings, Watch } from "./types.ts";

export type AlertReason = "below" | "drop";

export interface DropCheck {
  newCostHc: number;
  store: string;
  /** This store's previous confirmed cost, or null. */
  previousSameStoreHc: number | null;
  /** The lowest previous confirmed cost across stores, or null. */
  previousBestHc: number | null;
  watch: Pick<Watch, "alertBelowHc" | "alertDropBps" | "stores">;
}

/** Decide whether a new price should raise an alert, and why. Pure: no clock, no I/O. */
export function detectPriceDrop(c: DropCheck): AlertReason | null {
  const w = c.watch;
  if (w.stores && w.stores.length > 0 && !w.stores.includes(c.store)) return null;
  const fell = c.previousSameStoreHc === null || c.newCostHc < c.previousSameStoreHc;
  if (w.alertBelowHc !== null && c.newCostHc <= w.alertBelowHc && fell) return "below";
  if (w.alertDropBps !== null && c.previousBestHc !== null && c.previousBestHc > 0) {
    // (previous best - new) / previous best >= alertDropBps / 10000, without dividing
    if ((c.previousBestHc - c.newCostHc) * 10000 >= w.alertDropBps * c.previousBestHc) return "drop";
  }
  return null;
}

export interface RaiseAlertArgs {
  alerts: BlobStoreLike;
  settings: Settings;
  watch: Watch | null;
  product: Pick<Product, "id" | "name" | "vendPriceCents" | "taxKind" | "sample">;
  /** The new confirmed deal. */
  deal: StoredDeal;
  /** Confirmed latest deals (all stores) read BEFORE the new price was saved. */
  previous: readonly StoredDeal[];
  now: Date;
  /** Called with the saved alert; a failure is swallowed (the alert is already saved). */
  queue?: (alert: Alert) => Promise<unknown>;
}

/**
 * Detect a drop for a new confirmed price and, when there is one, save the alert and queue
 * the push. Returns the alert or null. Never throws because of the queue.
 */
export async function raisePriceDropAlert(a: RaiseAlertArgs): Promise<Alert | null> {
  if (!a.watch || a.deal.status !== "confirmed") return null;
  const others = a.previous.filter((p) => p.status === "confirmed" && p.productId === a.deal.productId);
  const sameStore = others.find((p) => p.store === a.deal.store) ?? null;
  const best = others.length ? Math.min(...others.map((p) => p.costPerUnitHc)) : null;
  const reason = detectPriceDrop({
    newCostHc: a.deal.costPerUnitHc,
    store: a.deal.store,
    previousSameStoreHc: sameStore ? sameStore.costPerUnitHc : null,
    previousBestHc: best,
    watch: a.watch,
  });
  if (!reason) return null;

  let profitHc: number | null = null;
  if (a.product.vendPriceCents) {
    const ms = moneySettings(a.settings);
    const machine = findMachine(ms, pickMachineId(a.settings));
    profitHc = profitPerItem({
      ...machineFees(machine),
      vendCents: a.product.vendPriceCents,
      divisor: machineDivisor(machine, a.product.taxKind === "other" ? "other" : "food"),
      costHc: a.deal.costPerUnitHc,
    }).profitHc;
  }
  const alert: Omit<Alert, "id"> = {
    productId: a.deal.productId,
    productName: a.product.name,
    dealId: a.deal.id,
    store: a.deal.store,
    kind: "price_drop",
    previousBestHc: best,
    newCostHc: a.deal.costPerUnitHc,
    profitHc,
    createdAt: a.now.toISOString(),
    sample: a.product.sample === true || a.deal.sample === true,
  };
  const saved = await saveAlert(a.alerts, alert, a.now);
  if (a.queue) {
    try {
      await a.queue(saved);
    } catch {
      // The alert is saved and shows in the app. A failed push must not fail the price save.
    }
  }
  return saved;
}

async function saveAlert(alerts: BlobStoreLike, alert: Omit<Alert, "id">, now: Date): Promise<Alert> {
  const base = `${now.toISOString()}-${alert.productId}`;
  for (let n = 0; n < 5; n += 1) {
    const id = n === 0 ? base : `${base}-${n + 1}`;
    const record: Alert = { id, ...alert };
    const res = await alerts.setJSON(`a/${id}`, record, { onlyIfNew: true });
    if (res.modified) return record;
  }
  throw new Error("could not save alert");
}

/** Newest alerts first. `limit` is clamped to 1..200. */
export async function listAlerts(alerts: BlobStoreLike, limit = 50): Promise<Alert[]> {
  const cap = Math.max(1, Math.min(Number.isFinite(limit) ? Math.floor(limit) : 50, 200));
  const { blobs } = await alerts.list({ prefix: "a/" });
  const keys = blobs.map((b) => b.key).sort().reverse().slice(0, cap);
  const rows = await Promise.all(keys.map((k) => alerts.get(k, { type: "json", consistency: "strong" })));
  return rows.filter((r): r is Alert => typeof r === "object" && r !== null && typeof (r as Alert).id === "string");
}
