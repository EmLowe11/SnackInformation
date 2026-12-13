// App settings: stores, memberships, counties, machines (fees) and the warning
// thresholds. One Blobs key (`settings` store, key `settings`), strong
// consistency, written only with `onlyIfNew` or `onlyIfMatch` (ADR 0001).
// Shapes are `Settings` and friends in `types.ts` (Iris's contract).
//
// Settings never hold budgets (env vars only, D5), secrets, or the store-domain
// allow-list (server code, `stores.ts`). Every default below is a working default
// labeled ASSUMPTION: until the owner confirms it (docs/08-owner-decisions.md).
// Rates come from `money.ts`, so there is one copy of each number.
import {
  DEFAULT_CARD_FEE_BPS,
  DEFAULT_COUNTY_SURTAX_BPS,
  DEFAULT_THRESHOLDS,
  divisorFor,
  type MachineInput,
  type MoneySettings,
  type StoreInput,
} from "./money.ts";
import type { CountySetting, Machine, Settings, StoreSetting, Thresholds } from "./types.ts";

export type { Settings } from "./types.ts";

/** Minimal slice of the Blobs `Store` API this app uses (so tests can pass an in-memory fake). */
export interface BlobStoreLike {
  get(key: string, opts?: { type?: "json"; consistency?: "strong" | "eventual" }): Promise<any>;
  getWithMetadata(
    key: string,
    opts?: { type?: "json"; consistency?: "strong" | "eventual" },
  ): Promise<{ data: any; etag: string; metadata?: Record<string, unknown> } | null>;
  setJSON(
    key: string,
    value: unknown,
    opts?: { onlyIfNew?: boolean; onlyIfMatch?: string; metadata?: Record<string, unknown> },
  ): Promise<{ modified: boolean; etag?: string }>;
  list(opts?: { prefix?: string }): Promise<{ blobs: Array<{ key: string; etag?: string }> }>;
  delete(key: string): Promise<void>;
}

export const SETTINGS_KEY = "settings";
/** "Never saved": the defaults are shown and the first save uses `onlyIfNew`. */
export const NEVER_SAVED = "1970-01-01T00:00:00.000Z";

const STORE_ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

// ---------------------------------------------------------------------------
// Defaults (ASSUMPTION until the owner confirms)
// ---------------------------------------------------------------------------

/** A fresh copy of the defaults. */
export function defaultSettings(): Settings {
  const store = (id: string, name: string, homeUrl: string | null, membershipName: string | null, membershipHeld = false): StoreSetting => ({
    id,
    name,
    homeUrl,
    membershipName,
    membershipHeld,
    membershipFeeCents: null, // the owner enters the yearly fee; it is shown on its own line (D9)
    enabled: true,
  });
  const county = (id: string, name: string, surtaxBps: number): CountySetting => ({
    id,
    name,
    surtaxBps, // ASSUMPTION: Orange 1/2%, Seminole 1%, not checked on DR-15DSS yet
    divisorConfirmed: false,
  });
  const machine = (id: string, name: string, countyId: string): Machine => ({
    id,
    name,
    county: countyId,
    fees: { cardFeeBps: DEFAULT_CARD_FEE_BPS, cardFixedCents: 0, cashlessShareBps: 10000, commissionBps: 0, shrinkBps: 0 }, // D3
  });
  return {
    version: 1,
    stores: [
      // D1: Sam's Club is the only membership held. Names and the store list are editable.
      store("sams-club", "Sam's Club", "https://www.samsclub.com/", "Sam's Club", true),
      store("costco", "Costco", "https://www.costco.com/", "Costco"),
      store("bjs", "BJ's", "https://www.bjs.com/", "BJ's"),
      store("walmart", "Walmart", "https://www.walmart.com/", null),
      store("amazon", "Amazon", "https://www.amazon.com/", null),
      store("target", "Target", "https://www.target.com/", null),
      store("publix", "Publix", "https://www.publix.com/", null),
      store("vistar", "Vistar", null, null),
      store("other", "Other store", null, null),
    ],
    counties: [county("seminole", "Seminole", DEFAULT_COUNTY_SURTAX_BPS.seminole), county("orange", "Orange", DEFAULT_COUNTY_SURTAX_BPS.orange)],
    machines: [machine("seminole", "Seminole machine", "seminole"), machine("orange", "Orange machine", "orange")], // D2
    defaultMachineId: "seminole", // ASSUMPTION: the owner picks the default machine in settings
    thresholds: { ...DEFAULT_THRESHOLDS }, // D10 (40% / 25%), D11, Q25 (14 days)
    updatedAt: NEVER_SAVED,
    updatedBy: null,
  };
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export interface FieldError {
  field: string;
  code: string;
}

export type Checked<T> = { ok: true; value: T } | { ok: false; error: FieldError };

// Control characters and bidi controls never belong in names (plain text only).
const BAD_TEXT = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/;

const fail = (field: string, code: string): { ok: false; error: FieldError } => ({ ok: false, error: { field, code } });

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** A trimmed text value of 1..max characters (0 allowed with `allowEmpty`), or an error naming the field. */
export function checkText(v: unknown, field: string, max: number, opts: { allowEmpty?: boolean } = {}): Checked<string> {
  if (typeof v !== "string") return fail(field, "must_be_text");
  const t = v.trim();
  if (t.length === 0 && !opts.allowEmpty) return fail(field, "required");
  if (t.length > max) return fail(field, "too_long");
  if (BAD_TEXT.test(t)) return fail(field, "bad_characters");
  return { ok: true, value: t };
}

export function checkInt(v: unknown, field: string, min: number, max: number): Checked<number> {
  if (typeof v !== "number" || !Number.isSafeInteger(v)) return fail(field, "must_be_whole_number");
  if (v < min || v > max) return fail(field, "out_of_range");
  return { ok: true, value: v };
}

/** https only, no embedded credentials, at most 500 characters. Returns the normalized URL. */
export function checkHttpsUrl(v: unknown, field: string): Checked<string> {
  if (typeof v !== "string" || v.length === 0 || v.length > 500) return fail(field, "bad_url");
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || u.username || u.password) return fail(field, "bad_url");
    return { ok: true, value: u.href };
  } catch {
    return fail(field, "bad_url");
  }
}

function unknownKey(obj: Record<string, unknown>, allowed: readonly string[], prefix: string): FieldError | null {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) return { field: prefix ? `${prefix}.${k}` : k, code: "unknown_field" };
  }
  return null;
}

function checkStore(raw: unknown, i: number): Checked<StoreSetting> {
  const p = `stores[${i}]`;
  if (!isPlainObject(raw)) return fail(p, "must_be_object");
  const bad = unknownKey(raw, ["id", "name", "homeUrl", "membershipName", "membershipHeld", "membershipFeeCents", "enabled"], p);
  if (bad) return { ok: false, error: bad };
  if (typeof raw.id !== "string" || !STORE_ID_RE.test(raw.id)) return fail(`${p}.id`, "bad_id");
  const name = checkText(raw.name, `${p}.name`, 60);
  if (!name.ok) return name;
  let homeUrl: string | null = null;
  if (raw.homeUrl != null && raw.homeUrl !== "") {
    const u = checkHttpsUrl(raw.homeUrl, `${p}.homeUrl`);
    if (!u.ok) return u;
    homeUrl = u.value;
  }
  let membershipName: string | null = null;
  if (raw.membershipName != null && raw.membershipName !== "") {
    const m = checkText(raw.membershipName, `${p}.membershipName`, 60);
    if (!m.ok) return m;
    membershipName = m.value;
  }
  if (typeof raw.membershipHeld !== "boolean") return fail(`${p}.membershipHeld`, "must_be_true_or_false");
  if (typeof raw.enabled !== "boolean") return fail(`${p}.enabled`, "must_be_true_or_false");
  if (raw.membershipHeld && membershipName === null) return fail(`${p}.membershipName`, "required_when_held");
  let fee: number | null = null;
  if (raw.membershipFeeCents != null) {
    const f = checkInt(raw.membershipFeeCents, `${p}.membershipFeeCents`, 0, 1_000_000);
    if (!f.ok) return f;
    fee = f.value;
  }
  return {
    ok: true,
    value: { id: raw.id, name: name.value, homeUrl, membershipName, membershipHeld: raw.membershipHeld, membershipFeeCents: fee, enabled: raw.enabled },
  };
}

function checkCounty(raw: unknown, i: number): Checked<CountySetting> {
  const p = `counties[${i}]`;
  if (!isPlainObject(raw)) return fail(p, "must_be_object");
  const bad = unknownKey(raw, ["id", "name", "surtaxBps", "divisorConfirmed"], p);
  if (bad) return { ok: false, error: bad };
  if (typeof raw.id !== "string" || !STORE_ID_RE.test(raw.id)) return fail(`${p}.id`, "bad_id");
  const name = checkText(raw.name, `${p}.name`, 60);
  if (!name.ok) return name;
  const surtax = checkInt(raw.surtaxBps, `${p}.surtaxBps`, 0, 200);
  if (!surtax.ok) return surtax;
  try {
    divisorFor(surtax.value, "food"); // only rates in the Florida DOR table have a divisor
  } catch {
    return fail(`${p}.surtaxBps`, "unknown_rate");
  }
  if (typeof raw.divisorConfirmed !== "boolean") return fail(`${p}.divisorConfirmed`, "must_be_true_or_false");
  return { ok: true, value: { id: raw.id, name: name.value, surtaxBps: surtax.value, divisorConfirmed: raw.divisorConfirmed } };
}

function checkMachine(raw: unknown, i: number, counties: ReadonlySet<string>): Checked<Machine> {
  const p = `machines[${i}]`;
  if (!isPlainObject(raw)) return fail(p, "must_be_object");
  const bad = unknownKey(raw, ["id", "name", "county", "fees"], p);
  if (bad) return { ok: false, error: bad };
  if (typeof raw.id !== "string" || !STORE_ID_RE.test(raw.id)) return fail(`${p}.id`, "bad_id");
  const name = checkText(raw.name, `${p}.name`, 60);
  if (!name.ok) return name;
  if (typeof raw.county !== "string" || !counties.has(raw.county)) return fail(`${p}.county`, "unknown_county");
  const fp = `${p}.fees`;
  if (!isPlainObject(raw.fees)) return fail(fp, "must_be_object");
  const fbad = unknownKey(raw.fees, ["cardFeeBps", "cardFixedCents", "cashlessShareBps", "commissionBps", "shrinkBps"], fp);
  if (fbad) return { ok: false, error: fbad };
  const cardFee = checkInt(raw.fees.cardFeeBps, `${fp}.cardFeeBps`, 0, 3000);
  if (!cardFee.ok) return cardFee;
  const cardFixed = checkInt(raw.fees.cardFixedCents, `${fp}.cardFixedCents`, 0, 500);
  if (!cardFixed.ok) return cardFixed;
  const cashless = checkInt(raw.fees.cashlessShareBps, `${fp}.cashlessShareBps`, 0, 10000);
  if (!cashless.ok) return cashless;
  const commission = checkInt(raw.fees.commissionBps, `${fp}.commissionBps`, 0, 10000);
  if (!commission.ok) return commission;
  const shrink = checkInt(raw.fees.shrinkBps, `${fp}.shrinkBps`, 0, 10000);
  if (!shrink.ok) return shrink;
  return {
    ok: true,
    value: {
      id: raw.id,
      name: name.value,
      county: raw.county,
      fees: {
        cardFeeBps: cardFee.value,
        cardFixedCents: cardFixed.value,
        cashlessShareBps: cashless.value,
        commissionBps: commission.value,
        shrinkBps: shrink.value,
      },
    },
  };
}

function checkThresholds(raw: unknown): Checked<Thresholds> {
  const p = "thresholds";
  if (!isPlainObject(raw)) return fail(p, "must_be_object");
  const bad = unknownKey(raw, ["targetMarginBps", "redMarginBps", "maxCogsBps", "staleDays"], p);
  if (bad) return { ok: false, error: bad };
  const target = checkInt(raw.targetMarginBps, `${p}.targetMarginBps`, 0, 10000);
  if (!target.ok) return target;
  const red = checkInt(raw.redMarginBps, `${p}.redMarginBps`, 0, 10000);
  if (!red.ok) return red;
  if (red.value > target.value) return fail(`${p}.redMarginBps`, "above_target");
  const cogs = checkInt(raw.maxCogsBps, `${p}.maxCogsBps`, 0, 10000);
  if (!cogs.ok) return cogs;
  const stale = checkInt(raw.staleDays, `${p}.staleDays`, 1, 365);
  if (!stale.ok) return stale;
  return { ok: true, value: { targetMarginBps: target.value, redMarginBps: red.value, maxCogsBps: cogs.value, staleDays: stale.value } };
}

/** What the owner may send. The server sets `version`, `updatedAt` and `updatedBy`. */
export type SettingsInput = Omit<Settings, "updatedAt" | "updatedBy">;

/** Check a settings object from the owner. Strict: unknown keys are errors, and the error names the field. */
export function validateSettings(raw: unknown): Checked<SettingsInput> {
  if (!isPlainObject(raw)) return fail("settings", "must_be_object");
  const bad = unknownKey(raw, ["version", "stores", "counties", "machines", "defaultMachineId", "thresholds", "updatedAt", "updatedBy"], "");
  if (bad) return { ok: false, error: bad };
  if (!Array.isArray(raw.stores)) return fail("stores", "must_be_list");
  if (raw.stores.length < 1 || raw.stores.length > 40) return fail("stores", "out_of_range");
  const stores: StoreSetting[] = [];
  const seenStores = new Set<string>();
  for (let i = 0; i < raw.stores.length; i += 1) {
    const s = checkStore(raw.stores[i], i);
    if (!s.ok) return s;
    if (seenStores.has(s.value.id)) return fail(`stores[${i}].id`, "duplicate");
    seenStores.add(s.value.id);
    stores.push(s.value);
  }
  if (!Array.isArray(raw.counties)) return fail("counties", "must_be_list");
  if (raw.counties.length < 1 || raw.counties.length > 20) return fail("counties", "out_of_range");
  const counties: CountySetting[] = [];
  const seenCounties = new Set<string>();
  for (let i = 0; i < raw.counties.length; i += 1) {
    const c = checkCounty(raw.counties[i], i);
    if (!c.ok) return c;
    if (seenCounties.has(c.value.id)) return fail(`counties[${i}].id`, "duplicate");
    seenCounties.add(c.value.id);
    counties.push(c.value);
  }
  if (!Array.isArray(raw.machines)) return fail("machines", "must_be_list");
  if (raw.machines.length < 1 || raw.machines.length > 20) return fail("machines", "out_of_range");
  const machines: Machine[] = [];
  const seenMachines = new Set<string>();
  for (let i = 0; i < raw.machines.length; i += 1) {
    const m = checkMachine(raw.machines[i], i, seenCounties);
    if (!m.ok) return m;
    if (seenMachines.has(m.value.id)) return fail(`machines[${i}].id`, "duplicate");
    seenMachines.add(m.value.id);
    machines.push(m.value);
  }
  if (typeof raw.defaultMachineId !== "string" || !seenMachines.has(raw.defaultMachineId)) return fail("defaultMachineId", "unknown_machine");
  const thresholds = checkThresholds(raw.thresholds);
  if (!thresholds.ok) return thresholds;
  return { ok: true, value: { version: 1, stores, counties, machines, defaultMachineId: raw.defaultMachineId, thresholds: thresholds.value } };
}

// ---------------------------------------------------------------------------
// Blobs access
// ---------------------------------------------------------------------------

export interface LoadedSettings {
  settings: Settings;
  /** Blobs etag, or null when nothing is stored yet (the defaults are shown). */
  etag: string | null;
}

/** Read the settings (strong store). Falls back to the defaults when none are saved. */
export async function readSettings(store: BlobStoreLike): Promise<LoadedSettings> {
  const hit = await store.getWithMetadata(SETTINGS_KEY, { type: "json", consistency: "strong" });
  if (!hit || !hit.data) return { settings: defaultSettings(), etag: null };
  const checked = validateSettings(hit.data);
  // A stored record that no longer validates must not take the app down: show the defaults,
  // keep the etag so the owner's next save replaces it.
  if (!checked.ok) return { settings: defaultSettings(), etag: hit.etag ?? null };
  const d = hit.data as Record<string, unknown>;
  return {
    settings: {
      ...checked.value,
      updatedAt: typeof d.updatedAt === "string" ? d.updatedAt : NEVER_SAVED,
      updatedBy: typeof d.updatedBy === "string" ? d.updatedBy : null,
    },
    etag: hit.etag ?? null,
  };
}

export type WriteOutcome = { ok: true; settings: Settings; etag: string | null } | { ok: false; conflict: true };

/**
 * Save settings with a conditional write. `expectedEtag`:
 *  - a string: write only if the stored copy still has that etag (the owner's screen was current),
 *  - null: write only if nothing is stored yet,
 *  - undefined: read-modify-write; retry up to 5 times when another write wins the race.
 */
export async function writeSettings(
  store: BlobStoreLike,
  next: SettingsInput,
  expectedEtag: string | null | undefined,
  now: Date,
  userId: string | null,
): Promise<WriteOutcome> {
  const value: Settings = { ...next, version: 1, updatedAt: now.toISOString(), updatedBy: userId };
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let cond: { onlyIfNew: true } | { onlyIfMatch: string };
    if (expectedEtag === undefined) {
      const cur = await store.getWithMetadata(SETTINGS_KEY, { type: "json", consistency: "strong" });
      cond = cur?.etag ? { onlyIfMatch: cur.etag } : { onlyIfNew: true };
    } else {
      cond = expectedEtag === null ? { onlyIfNew: true } : { onlyIfMatch: expectedEtag };
    }
    const res = await store.setJSON(SETTINGS_KEY, value, cond);
    if (res.modified) return { ok: true, settings: value, etag: res.etag ?? null };
    if (expectedEtag !== undefined) return { ok: false, conflict: true };
  }
  return { ok: false, conflict: true };
}

// ---------------------------------------------------------------------------
// The shape `money.ts` reads (stores, machines with their county's rate, thresholds)
// ---------------------------------------------------------------------------

/**
 * Settings as `money.ts` (`dealView`, `bestTrip`) wants them. A machine takes its
 * surtax and `divisorConfirmed` from its county; the divisor itself comes from the
 * Florida DOR table in `money.ts`, not from a stored number.
 */
export function moneySettings(settings: Settings): MoneySettings & { machines: MachineInput[]; stores: StoreInput[] } {
  const stores: StoreInput[] = settings.stores.map((s) => ({
    id: s.id,
    label: s.name,
    membershipName: s.membershipName,
    membershipHeld: s.membershipHeld,
    membershipAnnualFeeCents: s.membershipFeeCents,
  }));
  const machines: MachineInput[] = settings.machines.map((m) => {
    const county = settings.counties.find((c) => c.id === m.county);
    return {
      id: m.id,
      county: m.county,
      surtaxBps: county?.surtaxBps,
      divisorConfirmed: county?.divisorConfirmed === true,
      fees: m.fees,
    };
  });
  return { thresholds: settings.thresholds, stores, machines, defaultMachineId: settings.defaultMachineId };
}

/** The machine id to use: the requested one if it exists, else the default. */
export function pickMachineId(settings: Settings, requested?: string | null): string {
  if (requested && settings.machines.some((m) => m.id === requested)) return requested;
  if (settings.machines.some((m) => m.id === settings.defaultMachineId)) return settings.defaultMachineId;
  return settings.machines[0]!.id;
}
