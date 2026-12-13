// POST /api/prices: the owner enters a price (confirmed at once).
// POST /api/prices/:id/confirm: the owner confirms an agent lead, optionally correcting it.
// The server sets ids, time, cost per unit (money.ts) and status. A confirmed price is appended to
// history, becomes `latest/` for its store, and may raise a price-drop alert for a favorite.
import type { Config, Context } from "@netlify/functions";
import { raisePriceDropAlert } from "./_lib/alerts.ts";
import { guarded, type GuardUser } from "./_lib/auth.ts";
import {
  bodyOf,
  buildOwnerDeal,
  confirmLead,
  getProduct,
  getWatch,
  invalid,
  isId,
  readLatest,
  recordDeal,
  saved,
  tryStores,
  validateConfirmInput,
  validatePriceInput,
  type AppStores,
  type StoredDeal,
} from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";
import { dealView, findMachine, type DealInput } from "./_lib/money.ts";
import { queueAlertSend } from "./_lib/push.ts";
import { pickMachineId, readSettings } from "./_lib/settings.ts";
import type { Alert, Product, Settings } from "./_lib/types.ts";

async function afterConfirmedPrice(
  stores: AppStores,
  settings: Settings,
  product: Product | null,
  deal: StoredDeal,
  previous: StoredDeal[],
  user: GuardUser,
  context: Context,
  now: Date,
): Promise<Alert | null> {
  if (!product) return null;
  try {
    const watch = await getWatch(stores.watch, product.id);
    return await raisePriceDropAlert({
      alerts: stores.alerts,
      settings,
      watch,
      product,
      deal,
      previous,
      now,
      // The push goes through the background function with the caller's token (ADR 0002). A failure
      // is swallowed inside raisePriceDropAlert: a price save never fails because push did.
      queue: (alert) => queueAlertSend({ alertId: alert.id, token: user.accessToken }, context),
    });
  } catch {
    return null; // the price is already saved; the alert can be missed, the price cannot
  }
}

function viewOf(deal: StoredDeal, product: Product | null, settings: Settings, now: Date) {
  const machine = findMachine(settings, pickMachineId(settings));
  return dealView(deal as unknown as DealInput, product, machine, settings, now);
}

export default guarded({ need: "super_admin" }, async (req: Request, context: Context, user: GuardUser) => {
  if (req.method !== "POST") return problem(405, "method_not_allowed");
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;
  const now = new Date();
  const { settings } = await readSettings(stores.settings);
  const id = context.params?.id;

  if (id === undefined) {
    const body = await bodyOf(req);
    if (body instanceof Response) return body;
    const checked = validatePriceInput(body.data, settings.stores);
    if (!checked.ok) return invalid(checked.error);
    const product = await getProduct(stores.products, checked.value.productId);
    if (!product) return problem(404, "not_found", { field: "productId" });
    const store = settings.stores.find((s) => s.id === checked.value.store)!;
    const built = buildOwnerDeal(checked.value, product, store, settings, user.id, now);
    if (!built.ok) return invalid(built.error);
    const previous = await readLatest(stores.prices, product.id); // before the new price is saved
    await recordDeal(stores.prices, built.value);
    const alert = await afterConfirmedPrice(stores, settings, product, built.value, previous, user, context, now);
    return saved({ deal: built.value, view: viewOf(built.value, product, settings, now), alert }, 201);
  }

  // POST /api/prices/:id/confirm
  if (!isId(id)) return problem(404, "not_found");
  const body = await bodyOf(req, { optional: true });
  if (body instanceof Response) return body;
  const checked = validateConfirmInput(body.data);
  if (!checked.ok) return invalid(checked.error);
  const out = await confirmLead(stores.prices, id, checked.value, settings, user.id, now);
  if (!out.ok) return out.code === "not_found" ? problem(404, "not_found") : invalid({ field: out.field ?? "body", code: out.detail ?? "bad_price" });
  const product = await getProduct(stores.products, out.deal.productId);
  const alert = out.alreadyConfirmed ? null : await afterConfirmedPrice(stores, settings, product, out.deal, out.previous, user, context, now);
  return saved({ deal: out.deal, view: viewOf(out.deal, product, settings, now), alert, alreadyConfirmed: out.alreadyConfirmed });
});

export const config: Config = { path: ["/api/prices", "/api/prices/:id/confirm"], method: ["POST"] };
