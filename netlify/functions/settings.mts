// /api/settings: stores and memberships, machines (county, fees, divisor), thresholds.
// GET returns { settings, etag }. PUT takes { settings, etag? }: with an etag the save is refused
// (409 conflict) when the settings changed since the owner loaded them; `etag: null` means
// "nothing saved yet". Writes are onlyIfNew / onlyIfMatch (ADR 0001). Never budgets (env vars, D5).
import type { Config, Context } from "@netlify/functions";
import { guarded } from "./_lib/auth.ts";
import { bodyOf, invalid, ok, saved, tryStores } from "./_lib/catalog.ts";
import { problem } from "./_lib/http.ts";
import { readSettings, validateSettings, writeSettings } from "./_lib/settings.ts";

export default guarded({ need: "super_admin" }, async (req: Request, context: Context) => {
  const stores = tryStores(context);
  if (stores instanceof Response) return stores;

  if (req.method === "GET") {
    const { settings, etag } = await readSettings(stores.settings);
    return ok({ settings, etag });
  }
  if (req.method === "PUT") {
    const body = await bodyOf(req, { maxBytes: 64 * 1024 });
    if (body instanceof Response) return body;
    const data = body.data as Record<string, unknown>;
    for (const k of Object.keys(data)) if (k !== "settings" && k !== "etag") return invalid({ field: k, code: "unknown_field" });
    const checked = validateSettings(data.settings);
    if (!checked.ok) return invalid({ field: checked.error.field === "settings" ? "settings" : checked.error.field, code: checked.error.code });
    let expected: string | null | undefined;
    if (data.etag === undefined) expected = undefined;
    else if (data.etag === null) expected = null;
    else if (typeof data.etag === "string" && data.etag.length > 0 && data.etag.length <= 200) expected = data.etag;
    else return invalid({ field: "etag", code: "must_be_text" });
    const out = await writeSettings(stores.settings, checked.value, expected, new Date());
    if (!out.ok) return problem(409, "conflict");
    return saved({ settings: out.settings, etag: out.etag });
  }
  return problem(405, "method_not_allowed");
});

export const config: Config = { path: "/api/settings", method: ["GET", "PUT"] };
