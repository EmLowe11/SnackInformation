// App settings: stores, memberships, machines (county, divisor, fees) and the
// warning thresholds. One Blobs key (`settings` store, key `settings`), strong
// consistency, written only with `onlyIfNew` or `onlyIfMatch` (ADR 0001).
//
// Settings never hold budgets (env vars only, D5) and never hold secrets.
// Every default below is labeled ASSUMPTION: until the owner confirms it
// (docs/08-owner-decisions.md). Money numbers come from `money.ts`, so there is
// one copy of each rate.
import {
  DEFAULT_CARD_FEE_BPS,
  DEFAULT_COUNTY_SURTAX_BPS,
  DEFAULT_THRESHOLDS,
  divisorFor,
} from "./money.ts";

export interface StoreSetting {
  /** Same text as the deal format's `store` field ("Sams Club"). */
  id: string;
  /** Display name ("Sam's Club"). Plain text. */
  label: string;
  /** Membership this store needs, or null when none. */
  membershipName: string | null;
  /** The owner holds that membership (D1: Sam's Club only, for now). */
  membershipHeld: boolean;
  /** Yearly fee in whole cents. Shown on its own line, never in cost per unit (D9). */
  membershipAnnualFeeCents: number | null;
  /** The owner shows an Annual Resale Certificate here, so purchase tax is 0. */
  usesResaleCertificate: boolean;
}

export interface MachineSetting {
  id: string;
  name: string;
  /** County key, for display ("seminole", "orange"). */
  county: string;
  /** County surtax in basis points (50 = 1/2%). */
  surtaxBps: number;
  /** Florida vending divisor as a decimal string ("1.0686"). Not 1 + rate. */
  divisor: string;
  /** True only after the owner checked the county against Florida DOR form DR-15DSS. */
  divisorConfirmed: boolean;
  cardFeeBps: number;
  cardFixedCents: number;
  cashlessShareBps: number;
  commissionBps: number;
  shrinkBps: number;
}

export interface ThresholdSetting {
  targetMarginBps: number;
  redMarginBps: number;
  maxCogsBps: number;
  staleDays: number;
}

export interface AppSettings {
  version: 1;
  stores: StoreSetting[];
  machines: MachineSetting[];
  defaultMachineId: string;
  thresholds: ThresholdSetting;
  updatedAt: string | null;
}

/** Minimal slice of the Blobs `Store` API this file needs (so tests can pass a fake). */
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

const SHAPE_STORES: Array<Omit<StoreSetting, "membershipHeld">> = [
  // ASSUMPTION: store list and memberships come from the deal format's store enum
  // (docs/02) and D1. Membership names and fees are placeholders until the owner edits them.
  { id: "Sams Club", label: "Sam's Club", membershipName: "Sam's Club", membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "Costco", label: "Costco", membershipName: "Costco", membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "BJs", label: "BJ's", membershipName: "BJ's", membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "Walmart", label: "Walmart", membershipName: null, membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "Amazon", label: "Amazon", membershipName: null, membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "Target", label: "Target", membershipName: null, membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "Publix", label: "Publix", membershipName: null, membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "Vistar", label: "Vistar", membershipName: null, membershipAnnualFeeCents: null, usesResaleCertificate: true },
  { id: "Other", label: "Other store", membershipName: null, membershipAnnualFeeCents: null, usesResaleCertificate: true },
];

function machineDefault(id: string, name: string, county: "seminole" | "orange"): MachineSetting {
  const surtaxBps = DEFAULT_COUNTY_SURTAX_BPS[county];
  return {
    id,
    name,
    county,
    surtaxBps,
    divisor: divisorFor(surtaxBps, "food"),
    divisorConfirmed: false, // ASSUMPTION: county rates unconfirmed until the owner checks DR-15DSS
    cardFeeBps: DEFAULT_CARD_FEE_BPS, // D3: 6%
    cardFixedCents: 0,
    cashlessShareBps: 10000, // D3: 100%
    commissionBps: 0, // D3
    shrinkBps: 0, // D3
  };
}

/** A fresh copy of the defaults. ASSUMPTION: everything here is a working default (docs/08). */
export function defaultSettings(): AppSettings {
  return {
    version: 1,
    stores: SHAPE_STORES.map((s) => ({ ...s, membershipHeld: s.id === "Sams Club" })), // D1
    machines: [
      machineDefault("seminole", "Seminole machine", "seminole"), // D2
      machineDefault("orange", "Orange machine", "orange"), // D2
    ],
    defaultMachineId: "seminole", // ASSUMPTION: the owner picks the default machine in settings
    thresholds: { ...DEFAULT_THRESHOLDS }, // D10 (40% / 25%), D11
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
const ID_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;
const DIVISOR_RE = /^\d\.\d{1,5}$/;

const fail = (field: string, code: string): { ok: false; error: FieldError } => ({ ok: false, error: { field, code } });

export function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
}

/** A trimmed text value of 1..max characters, or an error naming the field. */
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

function unknownKey(obj: Record<string, unknown>, allowed: readonly string[], prefix: string): FieldError | null {
  for (const k of Object.keys(obj)) {
    if (!allowed.includes(k)) return { field: prefix ? `${prefix}.${k}` : k, code: "unknown_field" };
  }
  return null;
}

function checkStore(raw: unknown, i: number): Checked<StoreSetting> {
  const p = `stores[${i}]`;
  if (!isPlainObject(raw)) return fail(p, "must_be_object");
  const bad = unknownKey(raw, ["id", "label", "membershipName", "membershipHeld", "membershipAnnualFeeCents", "usesResaleCertificate"], p);
  if (bad) return { ok: false, error: bad };
  const id = checkText(raw.id, `${p}.id`, 40);
  if (!id.ok) return id;
  const label = checkText(raw.label, `${p}.label`, 60);
  if (!label.ok) return label;
  let membershipName: string | null = null;
  if (raw.membershipName != null) {
    const m = checkText(raw.membershipName, `${p}.membershipName`, 60);
    if (!m.ok) return m;
    membershipName = m.value;
  }
  if (typeof raw.membershipHeld !== "boolean") return fail(`${p}.membershipHeld`, "must_be_true_or_false");
  if (typeof raw.usesResaleCertificate !== "boolean") return fail(`${p}.usesResaleCertificate`, "must_be_true_or_false");
  let fee: number | null = null;
  if (raw.membershipAnnualFeeCents != null) {
    const f = checkInt(raw.membershipAnnualFeeCents, `${p}.membershipAnnualFeeCents`, 0, 1_000_000);
    if (!f.ok) return f;
    fee = f.value;
  }
  if (raw.membershipHeld && membershipName == null) return fail(`${p}.membershipName`, "required_when_held");
  return {
    ok: true,
    value: {
      id: id.value,
      label: label.value,
      membershipName,
      membershipHeld: raw.membershipHeld,
      membershipAnnualFeeCents: fee,
      usesResaleCertificate: raw.usesResaleCertificate,
    },
  };
}

function checkMachine(raw: unknown, i: number): Checked<MachineSetting> {
  const p = `machines[${i}]`;
  if (!isPlainObject(raw)) return fail(p, "must_be_object");
  const bad = unknownKey(
    raw,
    ["id", "name", "county", "surtaxBps", "divisor", "divisorConfirmed", "cardFeeBps", "cardFixedCents", "cashlessShareBps", "commissionBps", "shrinkBps"],
    p,
  );
  if (bad) return { ok: false, error: bad };
  if (typeof raw.id !== "string" || !ID_RE.test(raw.id)) return fail(`${p}.id`, "bad_id");
  const name = checkText(raw.name, `${p}.name`, 60);
  if (!name.ok) return name;
  const county = checkText(raw.county, `${p}.county`, 40);
  if (!county.ok) return county;
  const surtax = checkInt(raw.surtaxBps, `${p}.surtaxBps`, 0, 200);
  if (!surtax.ok) return surtax;
  if (typeof raw.divisor !== "string" || !DIVISOR_RE.test(raw.divisor)) return fail(`${p}.divisor`, "bad_divisor");
  // Florida vending divisors run from 1.0645 up to about 1.0833; allow a little room.
  const dv = Number(raw.divisor);
  if (dv < 1 || dv > 1.2) return fail(`${p}.divisor`, "out_of_range");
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
      divisor: raw.divisor,
      divisorConfirmed: raw.divisorConfirmed,
      cardFeeBps: cardFee.value,
      cardFixedCents: cardFixed.value,
      cashlessShareBps: cashless.value,
      commissionBps: commission.value,
      shrinkBps: shrink.value,
    },
  };
}

function checkThresholds(raw: unknown): Checked<ThresholdSetting> {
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
  return {
    ok: true,
    value: { targetMarginBps: target.value, redMarginBps: red.value, maxCogsBps: cogs.value, staleDays: stale.value },
  };
}

/**
 * Check a settings object from the owner. Strict: unknown keys are errors, and the
 * error names the field. The server sets `version` and `updatedAt`.
 */
export function validateSettings(raw: unknown): Checked<Omit<AppSettings, "updatedAt">> {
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
    if (seenStores.has(s.value.id)) return fail(`stores[${i}].id`, "duplicate");
    seenStores.add(s.value.id);
    stores.push(s.value);
  }
  if (!Array.isArray(raw.machines)) return fail("machines", "must_be_list");
  if (raw.machines.length < 1 || raw.machines.length > 20) return fail("machines", "out_of_range");
  const machines: MachineSetting[] = [];
  const seenMachines = new Set<string>();
  for (let i = 0; i < raw.machines.length; i += 1) {
    const m = checkMachine(raw.machines[i], i);
    if (!m.ok) return m;
    if (seenMachines.has(m.value.id)) return fail(`machines[${i}].id`, "duplicate");
    seenMachines.add(m.value.id);
    machines.push(m.value);
  }
  if (typeof raw.defaultMachineId !== "string" || !seenMachines.has(raw.defaultMachineId)) {
    return fail("defaultMachineId", "unknown_machine");
  }
  const thresholds = checkThresholds(raw.thresholds);
  if (!thresholds.ok) return thresholds;
  return {
    ok: true,
    value: { version: 1, stores, machines, defaultMachineId: raw.defaultMachineId, thresholds: thresholds.value },
  };
}

// ---------------------------------------------------------------------------
// Blobs access
// ---------------------------------------------------------------------------

export interface LoadedSettings {
  settings: AppSettings;
  /** Blobs etag, or null when nothing is stored yet (the defaults are shown). */
  etag: string | null;
}

/** Read the settings (strong store). Falls back to the defaults when none are saved. */
export async function readSettings(store: BlobStoreLike): Promise<LoadedSettings> {
  const hit = await store.getWithMetadata(SETTINGS_KEY, { type: "json", consistency: "strong" });
  if (!hit || !hit.data) return { settings: defaultSettings(), etag: null };
  const checked = validateSettings(hit.data);
  // A stored record that no longer validates must not take the app down: use defaults, keep the etag
  // so the owner's next save replaces it.
  if (!checked.ok) return { settings: defaultSettings(), etag: hit.etag ?? null };
  const updatedAt = typeof hit.data.updatedAt === "string" ? hit.data.updatedAt : null;
  return { settings: { ...checked.value, updatedAt }, etag: hit.etag ?? null };
}

export type WriteOutcome = { ok: true; settings: AppSettings; etag: string | null } | { ok: false; conflict: true };

/**
 * Save settings with a conditional write. `expectedEtag`:
 *  - a string: write only if the stored copy still has that etag (the owner's screen was current),
 *  - null: write only if nothing is stored yet,
 *  - undefined: read-modify-write; retry up to 5 times when another write wins the race.
 */
export async function writeSettings(
  store: BlobStoreLike,
  next: Omit<AppSettings, "updatedAt">,
  expectedEtag: string | null | undefined,
  now: Date,
): Promise<WriteOutcome> {
  const value: AppSettings = { ...next, version: 1, updatedAt: now.toISOString() };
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

/** The machine to use for money math: the requested one, else the default, else the first. */
export function pickMachine(settings: AppSettings, machineId?: string | null): MachineSetting {
  const found = machineId ? settings.machines.find((m) => m.id === machineId) : undefined;
  return found ?? settings.machines.find((m) => m.id === settings.defaultMachineId) ?? settings.machines[0]!;
}
