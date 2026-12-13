// App budget ledger (rate-spend-limits layer 2; D5). Owner: Otto.
// Store `usage` (strong + onlyIfMatch, ADR 0001): `day/{yyyy-mm-dd}`,
// `month/{yyyy-mm}`, `user/{userId}/{yyyy-mm-dd}`. Amounts are integer micro-USD.
//
// reserve(): before a paid call, hold the worst case on the day AND the month
//   record; refuse if either would pass its limit.
// settle(): after the call, release the hold and add the real cost.
// A hold that is never settled (the function died) expires after HOLD_TTL_MS
// and is then counted as SPENT at its full amount: a crash can only make the
// ledger stricter, never looser.
//
// Budgets come only from env vars DAILY_BUDGET_USD and MONTHLY_BUDGET_USD
// (never from Blobs or data files). Missing or invalid → every paid call is
// refused (fail closed).
//
// Days and months are UTC. ASSUMPTION: the owner is in America/New_York, so
// "today" turns over at 7 or 8 pm local time; say if local days are wanted.

import type { MicroUsd, UsageRecord, UsageTotals } from "./types.ts";

/** The subset of a Netlify Blobs store this module uses (tests pass an in-memory one). */
export interface KV {
  getWithMetadata(key: string, opts: { type: "json" }): Promise<{ data: unknown; etag?: string } | null>;
  setJSON(key: string, value: unknown, opts?: { onlyIfMatch?: string; onlyIfNew?: boolean }): Promise<{ modified: boolean; etag?: string }>;
}

export interface Hold {
  micro: MicroUsd;
  at: string;
}
/** UsageRecord plus open holds; reservedMicroUsd is always the sum of holds. */
export interface LedgerRecord extends UsageRecord {
  holds: Record<string, Hold>;
  /** Holds that expired into spend, by id, so a late settle() can correct them. */
  expired: Record<string, MicroUsd>;
}

export const HOLD_TTL_MS = 20 * 60 * 1000; // background deal tasks run up to 15 min
const MAX_CAS_TRIES = 8;

export interface Limits {
  dailyMicroUsd: MicroUsd;
  monthlyMicroUsd: MicroUsd;
}

/** Reads DAILY_BUDGET_USD and MONTHLY_BUDGET_USD. null = not configured → refuse paid calls. */
export function readLimits(get: (name: string) => string | undefined): Limits | null {
  const parse = (v: string | undefined): number | null => {
    if (v == null) return null;
    const t = v.trim();
    if (!/^\d{1,6}(\.\d{1,2})?$/.test(t)) return null;
    const [w, f = ""] = t.split(".");
    return Number(w) * 1_000_000 + Number(f.padEnd(2, "0")) * 10_000;
  };
  const d = parse(get("DAILY_BUDGET_USD"));
  const m = parse(get("MONTHLY_BUDGET_USD"));
  if (d == null || m == null || d <= 0 || m <= 0) return null;
  return { dailyMicroUsd: d, monthlyMicroUsd: m };
}

export function dayKey(now: Date): string {
  return `day/${now.toISOString().slice(0, 10)}`;
}
export function monthKey(now: Date): string {
  return `month/${now.toISOString().slice(0, 7)}`;
}
export function userKey(userId: string, now: Date): string {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) throw new Error("bad user id");
  return `user/${userId}/${now.toISOString().slice(0, 10)}`;
}

function emptyRecord(now: Date): LedgerRecord {
  return {
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    webSearches: 0,
    costMicroUsd: 0,
    reservedMicroUsd: 0,
    messages: 0,
    dealSearches: 0,
    proposals: 0,
    updatedAt: now.toISOString(),
    holds: {},
    expired: {},
  };
}

function normalize(data: unknown, now: Date): LedgerRecord {
  const r = { ...emptyRecord(now), ...(data && typeof data === "object" ? (data as Partial<LedgerRecord>) : {}) };
  r.holds = { ...(r.holds ?? {}) };
  r.expired = { ...(r.expired ?? {}) };
  // Expired holds become spend at full value (fail safe).
  for (const [id, h] of Object.entries(r.holds)) {
    if (now.getTime() - Date.parse(h.at) > HOLD_TTL_MS || !Number.isFinite(Date.parse(h.at))) {
      r.costMicroUsd += h.micro;
      r.expired[id] = h.micro;
      delete r.holds[id];
    }
  }
  r.reservedMicroUsd = Object.values(r.holds).reduce((s, h) => s + h.micro, 0);
  return r;
}

/** Read-modify-write with onlyIfNew / onlyIfMatch and a bounded retry. `change` returns null to abort. */
export async function casUpdate<T>(
  kv: KV,
  key: string,
  now: Date,
  change: (rec: LedgerRecord) => { rec: LedgerRecord; out: T } | { abort: T },
): Promise<T> {
  for (let i = 0; i < MAX_CAS_TRIES; i++) {
    const cur = await kv.getWithMetadata(key, { type: "json" });
    const rec = normalize(cur?.data, now);
    const res = change(rec);
    if ("abort" in res) return res.abort;
    res.rec.reservedMicroUsd = Object.values(res.rec.holds).reduce((s, h) => s + h.micro, 0);
    res.rec.updatedAt = now.toISOString();
    const w = cur?.etag ? await kv.setJSON(key, res.rec, { onlyIfMatch: cur.etag }) : await kv.setJSON(key, res.rec, { onlyIfNew: true });
    if (w.modified) return res.out;
    await new Promise((r) => setTimeout(r, 10 + Math.floor(Math.random() * 40) * (i + 1)));
  }
  throw new Error(`usage ledger busy: ${key}`);
}

export interface Reservation {
  id: string;
  microUsd: MicroUsd;
  day: string;
  month: string;
  user: string;
}

export type ReserveResult =
  | { ok: true; reservation: Reservation }
  | { ok: false; scope: "day" | "month"; remainingMicroUsd: MicroUsd };

function remaining(rec: LedgerRecord, limit: number): number {
  return limit - rec.costMicroUsd - rec.reservedMicroUsd;
}

/** Hold `microUsd` on today's and this month's records. */
export async function reserve(kv: KV, args: { userId: string; microUsd: MicroUsd; limits: Limits; now?: Date }): Promise<ReserveResult> {
  const now = args.now ?? new Date();
  if (!Number.isSafeInteger(args.microUsd) || args.microUsd <= 0) throw new Error("reservation must be a positive integer");
  const id = crypto.randomUUID();
  const hold: Hold = { micro: args.microUsd, at: now.toISOString() };
  const r: Reservation = { id, microUsd: args.microUsd, day: dayKey(now), month: monthKey(now), user: userKey(args.userId, now) };

  const dayOk = await casUpdate(kv, r.day, now, (rec) => {
    const left = remaining(rec, args.limits.dailyMicroUsd);
    if (left < args.microUsd) return { abort: { ok: false as const, scope: "day" as const, remainingMicroUsd: Math.max(0, left) } };
    rec.holds[id] = hold;
    return { rec, out: null };
  });
  if (dayOk) return dayOk;

  const monthOk = await casUpdate(kv, r.month, now, (rec) => {
    const left = remaining(rec, args.limits.monthlyMicroUsd);
    if (left < args.microUsd) return { abort: { ok: false as const, scope: "month" as const, remainingMicroUsd: Math.max(0, left) } };
    rec.holds[id] = hold;
    return { rec, out: null };
  });
  if (monthOk) {
    await release(kv, r.day, id, now);
    return monthOk;
  }
  return { ok: true, reservation: r };
}

async function release(kv: KV, key: string, id: string, now: Date): Promise<void> {
  await casUpdate(kv, key, now, (rec) => {
    if (!rec.holds[id]) return { abort: undefined };
    delete rec.holds[id];
    return { rec, out: undefined };
  });
}

/**
 * Release the hold and add the real usage to the day, month and user records.
 * `usage === null` means the real usage is unknown (the call failed mid-way):
 * the full hold is counted as spent.
 */
export async function settle(kv: KV, r: Reservation, usage: UsageTotals | null, now: Date = new Date()): Promise<void> {
  const add = (rec: LedgerRecord, held: boolean) => {
    const u = usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, webSearches: 0, costMicroUsd: r.microUsd };
    rec.inputTokens += u.inputTokens;
    rec.outputTokens += u.outputTokens;
    rec.cacheReadTokens += u.cacheReadTokens;
    rec.cacheWriteTokens += u.cacheWriteTokens;
    rec.webSearches += u.webSearches;
    rec.costMicroUsd += u.costMicroUsd;
    if (held) delete rec.holds[r.id];
  };
  for (const key of [r.day, r.month]) {
    await casUpdate(kv, key, now, (rec) => {
      // If the hold already expired into spend, take that amount back out first.
      const expired = rec.expired[r.id];
      if (expired) {
        rec.costMicroUsd -= expired;
        delete rec.expired[r.id];
      }
      add(rec, Boolean(rec.holds[r.id]));
      return { rec, out: undefined };
    });
  }
  await casUpdate(kv, r.user, now, (rec) => {
    add(rec, false);
    return { rec, out: undefined };
  });
}

export type Counter = "messages" | "proposals" | "dealSearches";

/** Per-user daily quota: increments the counter if it is under `limit`. */
export async function bumpUserCounter(kv: KV, args: { userId: string; counter: Counter; limit: number; now?: Date }): Promise<boolean> {
  const now = args.now ?? new Date();
  return casUpdate<boolean>(kv, userKey(args.userId, now), now, (rec) => {
    if (rec[args.counter] >= args.limit) return { abort: false };
    rec[args.counter] += 1;
    return { rec, out: true };
  });
}

export interface SpendSummary {
  today: { spentMicroUsd: MicroUsd; reservedMicroUsd: MicroUsd; limitMicroUsd: MicroUsd | null };
  month: { spentMicroUsd: MicroUsd; reservedMicroUsd: MicroUsd; limitMicroUsd: MicroUsd | null };
  user: { messages: number; proposals: number; dealSearches: number; spentMicroUsd: MicroUsd };
  day: string;
  monthKey: string;
}

export async function spendSummary(kv: KV, args: { userId: string; limits: Limits | null; now?: Date }): Promise<SpendSummary> {
  const now = args.now ?? new Date();
  const read = async (key: string) => normalize((await kv.getWithMetadata(key, { type: "json" }))?.data, now);
  const [d, m, u] = await Promise.all([read(dayKey(now)), read(monthKey(now)), read(userKey(args.userId, now))]);
  return {
    today: { spentMicroUsd: d.costMicroUsd, reservedMicroUsd: d.reservedMicroUsd, limitMicroUsd: args.limits?.dailyMicroUsd ?? null },
    month: { spentMicroUsd: m.costMicroUsd, reservedMicroUsd: m.reservedMicroUsd, limitMicroUsd: args.limits?.monthlyMicroUsd ?? null },
    user: { messages: u.messages, proposals: u.proposals, dealSearches: u.dealSearches, spentMicroUsd: u.costMicroUsd },
    day: dayKey(now).slice(4),
    monthKey: monthKey(now).slice(6),
  };
}

/** Micro-USD → whole cents, rounded up (for display; the server does the math). */
export function microToCentsCeil(m: MicroUsd): number {
  return Math.ceil(m / 10_000);
}
