// GET /api/alerts[?limit=]: price-drop alerts, newest first. super_admin only (Q22).
import type { Config, Context } from "@netlify/functions";
import { listAlerts } from "./_lib/alerts.ts";
import { guarded } from "./_lib/auth.ts";
import { invalid, ok, tryStores } from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";

export default guarded({ need: "super_admin" }, async (req: Request, context: Context) => {
  if (req.method !== "GET") return problem(405, "method_not_allowed");
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;
  const raw = new URL(req.url).searchParams.get("limit");
  let limit = 50;
  if (raw !== null) {
    if (!/^\d{1,3}$/.test(raw) || Number(raw) < 1) return invalid({ field: "limit", code: "must_be_whole_number" });
    limit = Math.min(Number(raw), 200);
  }
  return ok({ alerts: await listAlerts(stores.alerts, limit) });
});

export const config: Config = { path: "/api/alerts", method: ["GET"] };
