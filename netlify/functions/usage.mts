// GET /api/usage: Claude spend today and this month, for the Console (rate-spend-limits). Owner: Otto.
// Amounts are integer micro-USD from the ledger, plus whole cents rounded up for display.
import type { Config, Context } from "@netlify/functions";
import { guarded, type GuardUser } from "./_lib/auth.ts";
import { json } from "./_lib/http.ts";
import { openStore } from "./_lib/blobs.ts";
import { microToCentsCeil, readLimits, spendSummary, type KV } from "./_lib/budget.ts";
import { agentsEnabled } from "./_lib/claude.ts";

export default guarded({ need: "super_admin" }, async (_req: Request, context: Context, user: GuardUser) => {
  const limits = readLimits((n) => process.env[n]);
  const usage = openStore("usage", context, { consistency: "strong" }) as unknown as KV;
  const s = await spendSummary(usage, { userId: user.id, limits });
  const cents = (m: number | null) => (m == null ? null : microToCentsCeil(m));
  return json({
    enabled: agentsEnabled(),
    budgetConfigured: limits !== null,
    day: s.day,
    month: s.monthKey,
    today: { ...s.today, spentCents: cents(s.today.spentMicroUsd), reservedCents: cents(s.today.reservedMicroUsd), limitCents: cents(s.today.limitMicroUsd) },
    thisMonth: { ...s.month, spentCents: cents(s.month.spentMicroUsd), reservedCents: cents(s.month.reservedMicroUsd), limitCents: cents(s.month.limitMicroUsd) },
    you: s.user,
  });
});

export const config: Config = {
  path: "/api/usage",
  method: ["GET"],
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"], action: "rate_limit" },
};
