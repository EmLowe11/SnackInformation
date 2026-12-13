// App settings: stores, memberships, counties, machines (fees) and the warning
// thresholds. One Blobs key (`settings` store, key `settings`), strong
// consistency, written only with `onlyIfNew` or `onlyIfMatch` (ADR 0001).
// Shapes are `Settings` and friends in `types.ts` (Iris's contract).
//
// Settings never hold budgets (env vars only, D5), secrets, or the store-domain
// allow-list (server code, `stores.ts`). Every default below is a working default
// labeled ASSUMPTION: until the owner confirms it (docs/08-owner-decisions.md).
// Rates come from `money.ts`, so there is one copy of each number.
import { DEFAULT_CARD_FEE_BPS, DEFAULT_COUNTY_SURTAX_BPS, DEFAULT_THRESHOLDS, divisorFor, normalizeStore } from "./money.ts";
import type { Machine, Settings, StoreSetting, Thresholds } from "./types.ts";

export type { Settings } from "./types.ts";
/** The app's settings are exactly the canonical `Settings` of types.ts. */
export type AppSettings = Settings;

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

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

// ---------------------------------------------------------------------------
// Defaults (ASSUMPTION until the owner confirms)
// ---------------------------------------------------------------------------

/** A fresh copy of the defaults. `updatedAt` is null until the owner first saves. */
export function defaultSettings(): Settings {
  const store = (id: string, label: string, membershipName: string | null, membershipHeld = false): StoreSetting => ({
    id, // the deal format's store name; Blobs keys use normalizeStore(id)
    label,
    membershipName,
    membershipHeld,
    membershipAnnualFeeCents: null, // the owner enters the yearly fee; shown on its own line (D9)
    usesResaleCertificate: true, // ASSUMPTION: purchases for resale use the Annual Resale Certificate (doc 03)
    pickupTripCents: 0, // ASSUMPTION: the owner enters a store-run cost if wanted
    freeShippingThresholdCents: null,
  });
  const machine = (id: string, name: string, county: "seminole" | "orange"): Machine => {
    const surtaxBps = DEFAULT_COUNTY_SURTAX_BPS[county]; // ASSUMPTION: Orange 1/2%, Seminole 1%, unconfirmed (DR-15DSS)
    return {
      id,
      name,
      county,
      surtaxBps,
      divisor: divisorFor(surtaxBps, "food"),
      divisorConfirmed: false,
      cardFeeBps: DEFAULT_CARD_FEE_BPS, // D3: 6%
      cardFixedCents: 0,
      cashlessShareBps: 10000, // D3: 100%
      commissionBps: 0, // D3
      shrinkBps: 0, // D3
    };
  };
  return {
    version: 1,
    stores: [
      // D1: Sam's Club is the only membership held. The store list and names are editable.
      store("Sams Club", "Sam's Club", "Sam's Club", true),
      store("Costco", "Costco", "Costco"),
      store("BJs", "BJ's", "BJ's"),
      store("Walmart", "Walmart", null),
      store("Amazon", "Amazon", null),
      store("Target", "Target", null),
      store("Publix", "Publix", null),
      store("Vistar", "Vistar", null),
      store("Other", "Other store", null),
    ],
    machines: [machine("seminole", "Seminole machine", "seminole"), machine("orange", "Orange machine", "orange")], // D2
    defaultMachineId: "seminole", // ASSUMPTION: the owner picks the default machine in settings
    thresholds: { ...DEFAULT_THRESHOLDS }, // D10 (40% / 25%), D11, Q25 (14 days)
    updatedAt: null,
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
  const bad = unknownKey(
    raw,
    ["id", "label", "membershipName", "membershipHeld", "membershipAnnualFeeCents", "usesResaleCertificate", "pickupTripCents", "freeShippingThresholdCents"],
    p,
  );
  if (bad) return { ok: false, error: bad };
  const id = checkText(raw.id, `${p}.id`, 40);
  if (!id.ok) return id;
  if (normalizeStore(id.value) === "") return fail(`${p}.id`, "bad_id"); // the Blobs key is normalizeStore(id)
  const label = checkText(raw.label, `${p}.label`, 60);
  if (!label.ok) return label;
  let membershipName: string | null = null;
  if (raw.membershipName != null && raw.membershipName !== "") {
    const m = checkText(raw.membershipName, `${p}.membershipName`, 60);
    if (!m.ok) return m;
    membershipName = m.value;
  }
  if (typeof raw.membershipHeld !== "boolean") return fail(`${p}.membershipHeld`, "must_be_true_or_false");
  if (typeof raw.usesResaleCertificate !== "boolean") return fail(`${p}.usesResaleCertificate`, "must_be_true_or_false");
  if (raw.membershipHeld && membershipName === null) return fail(`${p}.membershipName`, "required_when_held");
  let fee: number | null = null;
  if (raw.membershipAnnualFeeCents != null) {
    const f = checkInt(raw.membershipAnnualFeeCents, `${p}.membershipAnnualFeeCents`, 0, 1_000_000);
    if (!f.ok) return f;
    fee = f.value;
  }
  const trip = checkInt(raw.pickupTripCents, `${p}.pickupTripCents`, 0, 100_000);
  if (!trip.ok) return trip;
  let threshold: number | null = null;
  if (raw.freeShippingThresholdCents != null) {
    const t = checkInt(raw.freeShippingThresholdCents, `${p}.freeShippingThresholdCents`, 0, 1_000_000);
    if (!t.ok) return t;
    threshold = t.value;
  }
  return {
    ok: true,
    value: {
      id: id.value,
      label: label.value,
      membershipName,
      membershipHeld: raw.membershipHeld,
      membershipAnnualFeeCents: fee,
      usesResaleCertificate: raw.usesResaleCertificate,
      pickupTripCents: trip.value,
      freeShippingThresholdCents: threshold,
    },
  };
}

function checkMachine(raw: unknown, i: number): Checked<Machine> {
  const p = `machines[${i}]`;
  if (!isPlainObject(raw)) return fail(p, "must_be_object");
  const bad = unknownKey(
    raw,
    ["id", "name", "county", "surtaxBps", "divisor", "divisorConfirmed", "cardFeeBps", "cardFixedCents", "cashlessShareBps", "commissionBps", "shrinkBps"],
    p,
  );
  if (bad) return { ok: false, error: bad };
  if (typeof raw.id !== "string" || !SLUG_RE.test(raw.id)) return fail(`${p}.id`, "bad_id");
  const name = checkText(raw.name, `${p}.name`, 60);
  if (!name.ok) return name;
  const county = checkText(raw.county, `${p}.county`, 40);
  if (!county.ok) return county;
  const surtax = checkInt(raw.surtaxBps, `${p}.surtaxBps`, 0, 200);
  if (!surtax.ok) return surtax;
  let divisor: string;
  try {
    // Set by the server from the Florida DOR table; a divisor sent by the client is ignored.
    divisor = divisorFor(surtax.value, "food");
  } catch {
    return fail(`${p}.surtaxBps`, "unknown_rate");
  }
  if (typeof raw.divisorConfirmed !== "boolean") return fail(`${p}.divisorConfirmed`, "must_be_true_or_false");
  const cardFee = checkInt(raw.cardFeeBps, `${p}.cardFeeBps`, 0, 3000);
  if (!cardFee.ok) return cardFee;
  const cardFixed = checkInt(raw.cardFixedCents, `${p}.cardFixedCents`, 0, 500);
  if (!cardFixed.ok) return cardFixed;
  const cashless = checkInt(raw.cashlessShareBps, `${p}.cashlessShareBps`, 0, 10000);
  if (!cashless.ok) return cashless;
  const commission = checkInt(raw.commissionBps, `${p}.commissionBps`, 0, 10000);
  if (!commission.ok) return commission;
  const shrink = checkInt(raw.shrinkBps, `${p}.shrinkBps`, 0, 10000);
  if (!shrink.ok) return shrink;
  return {
    ok: true,
    value: {
      id: raw.id,
      name: name.value,
      county: county.value,
      surtaxBps: surtax.value,
      divisor,
      divisorConfirmed: raw.divisorConfirmed,
      cardFeeBps: cardFee.value,
      cardFixedCents: cardFixed.value,
      cashlessShareBps: cashless.value,
      commissionBps: commission.value,
      shrinkBps: shrink.value,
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

/** What the owner may send. The server sets `version` and `updatedAt`. */
export type SettingsInput = Omit<Settings, "updatedAt">;

/** Check a settings object from the owner. Strict: unknown keys are errors, and the error names the field. */
export function validateSettings(raw: unknown): Checked<SettingsInput> {
  if (!isPlainObject(raw)) return fail("settings", "must_be_object");
  const bad = unknownKey(raw, ["version", "stores", "machines", "defaultMachineId", "thresholds", "updatedAt"], "");
  if (bad) return { ok: false, error: bad };
  if (!Array.isArray(raw.stores)) return fail("stores", "must_be_list");
  if (raw.stores.length < 1 || raw.stores.length > 40) return fail("stores", "out_of_range");
  const stores: StoreSetting[] = [];
  const seenStores = new Set<string>();
  for (let i = 0; i < raw.stores.length; i += 1) {
    const s = checkStore(raw.stores[i], i);
    if (!s.ok) return s;
    const key = normalizeStore(s.value.id);
    if (seenStores.has(key)) return fail(`stores[${i}].id`, "duplicate");
    seenStores.add(key);
    stores.push(s.value);
  }
  if (!Array.isArray(raw.machines)) return fail("machines", "must_be_list");
  if (raw.machines.length < 1 || raw.machines.length > 20) return fail("machines", "out_of_range");
  const machines: Machine[] = [];
  const seenMachines = new Set<string>();
  for (let i = 0; i < raw.machines.length; i += 1) {
    const m = checkMachine(raw.machines[i], i);
    if (!m.ok) return m;
    if (seenMachines.has(m.value.id)) return fail(`machines[${i}].id`, "duplicate");
    seenMachines.add(m.value.id);
    machines.push(m.value);
  }
  if (typeof raw.defaultMachineId !== "string" || !seenMachines.has(raw.defaultMachineId)) return fail("defaultMachineId", "unknown_machine");
  const thresholds = checkThresholds(raw.thresholds);
  if (!thresholds.ok) return thresholds;
  return { ok: true, value: { version: 1, stores, machines, defaultMachineId: raw.defaultMachineId, thresholds: thresholds.value } };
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
  const updatedAt = (hit.data as Record<string, unknown>).updatedAt;
  return { settings: { ...checked.value, updatedAt: typeof updatedAt === "string" ? updatedAt : null }, etag: hit.etag ?? null };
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
): Promise<WriteOutcome> {
  const value: Settings = { ...next, version: 1, updatedAt: now.toISOString() };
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

/** The machine id to use: the requested one if it exists, else the default, else the first. */
export function pickMachineId(settings: Settings, requested?: string | null): string {
  if (requested && settings.machines.some((m) => m.id === requested)) return requested;
  if (settings.machines.some((m) => m.id === settings.defaultMachineId)) return settings.defaultMachineId;
  return settings.machines[0]!.id;
}

/**
 * Settings as `money.ts` (`dealView`, `bestTrip`) wants them. The canonical `Settings`
 * already fits (flat machines, stores with `label`, resale, trip and free-shipping fields),
 * so this returns it as is. Kept as one named function so there is one place to adapt.
 */
export function moneySettings(settings: Settings): Settings {
  return settings;
}
