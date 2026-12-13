// Shared data shapes for Snack Deal Finder (owner: Iris, software-architect).
// The contract is docs/10-build-plan.md §1, ADR 0001 (Blobs keys) and
// ADR 0004 (build, dev overrides, agent knowledge, conversations).
//
// Rules that every shape here follows:
// - Money is integer cents (`...Cents`). Cost per unit is integer hundredths
//   of a cent (`...Hc`, 1 Hc = $0.0001). Rates are integer basis points
//   (`...Bps`, 600 = 6%). Spend is integer micro-USD (`...MicroUsd`).
// - IDs, timestamps and computed fields are set by the server, never taken
//   from a request or from the model.
// - Text from outside (product names, page snippets, model text) is plain
//   text and is rendered as text, never as HTML.
// - `sample: true` marks sample data (loaded only into local or dev stores,
//   shown as "Sample"). Real records have `sample: false`.
// This file holds types and a few constant lists only: no logic, no imports
// with side effects (erasable TypeScript, runs under Node type stripping).

import type { DealInput, MoneySettings, Thresholds } from "./money.ts";

// ---------------------------------------------------------------------------
// Scalars
// ---------------------------------------------------------------------------

/** Integer cents. */
export type Cents = number;
/** Integer hundredths of a cent (1 = $0.0001). */
export type Hc = number;
/** Integer basis points (10000 = 100%). */
export type Bps = number;
/** Integer micro-USD (1_000_000 = $1). */
export type MicroUsd = number;
/** ISO 8601 UTC time, made by the server: `new Date().toISOString()`. */
export type IsoTime = string;
/** Server-made ID (`crypto.randomUUID()`). */
export type Id = string;
/** Verified JWT `sub` (a UUID). Never a request field. */
export type UserId = string;
/**
 * Store name as the one deal format writes it ("Sams Club", "Costco", "Other").
 * It is `StoreSetting.name` and the `submit_deals` enum value. In Blobs keys use
 * `normalizeStore(name)` from money.ts ("samsclub"), never the raw name.
 */
export type StoreId = string;

// ---------------------------------------------------------------------------
// Blobs stores (ADR 0001 as amended by ADR 0004). `_lib/blobs.ts` opens them.
// ---------------------------------------------------------------------------

export const BLOB_STORES = [
  "products",
  "prices",
  "watch",
  "alerts",
  "push",
  "deal-jobs",
  "proposals",
  "settings",
  "usage",
  "conversations",
] as const;
export type BlobStoreName = (typeof BLOB_STORES)[number];

/** Stores that must be opened with `{ consistency: "strong" }`. */
export const STRONG_STORES: readonly BlobStoreName[] = [
  "deal-jobs",
  "proposals",
  "settings",
  "usage",
  "conversations",
];

// ---------------------------------------------------------------------------
// The one deal format (owner approved A15; docs/02). Store `prices`:
// `h/{productId}/{isoTime}-{rand6}` (append-only) and
// `latest/{productId}/{storeId}` (overwrite).
// ---------------------------------------------------------------------------

export type Fulfillment = "pickup" | "shipping" | "delivery" | "in_store_only" | "unknown";
export const FULFILLMENT: readonly Fulfillment[] = ["pickup", "shipping", "delivery", "in_store_only", "unknown"];

export type DealSource = "owner" | "receipt" | "agent_lead" | "import";
export const DEAL_SOURCES: readonly DealSource[] = ["owner", "receipt", "agent_lead", "import"];

/** `agent_lead` starts `unconfirmed` and is not a price until the owner confirms it. Owner entries and receipts are `confirmed`. */
export type DealStatus = "unconfirmed" | "confirmed";

export interface Deal {
  /** Server-made (`crypto.randomUUID()`). The history key adds `{isoTime}-{rand6}`. */
  id: Id;
  productId: Id;
  /** Plain text. */
  productName: string;
  brand: string;
  store: StoreId;
  /** https only; for `agent_lead` it must appear in that run's search results and match the store's domain list (`_lib/stores.ts`). Owner entries may have none. */
  url: string | null;
  unitSize: string;
  /** As the page says it (plain text), or null. */
  dealEnds: string | null;
  /** Short plain-text quote from the page, or the owner's note. */
  evidence: string;
  salePriceCents: Cents | null;
  regularPriceCents: Cents | null;
  /** Integer > 0. A deal without units is dropped. */
  unitsPerPack: number;
  fulfillment: Fulfillment;
  /** 0 for pickup and in-store; null when unknown. */
  shippingCents: Cents | null;
  membershipRequired: boolean;
  /** "" when none. The fee is never in cost per unit (D9). */
  membershipName: string;
  /** Free shipping only inside a qualifying order (warning free_shipping_needs_order, Q25). */
  freeShippingOnlyInOrder: boolean;
  /** Owner or receipt entries only (money.ts); null for agent leads. */
  couponCents: Cents | null;
  /** Purchase tax per pack; ignored when the store uses a resale certificate. Null for agent leads. */
  purchaseTaxCents: Cents | null;
  /** Server, from money.ts: (pack price + shipping) / units, in Hc. */
  costPerUnitHc: Hc;
  /** Server: false when shipping is unknown. */
  costIncludesShipping: boolean;
  source: DealSource;
  status: DealStatus;
  /** Server time when the price was seen. */
  checkedAt: IsoTime;
  /** Search result `page_age` (agent leads), else null. */
  pageAge: string | null;
  confirmedAt: IsoTime | null;
  confirmedBy: UserId | null;
  /** Deal-search job that produced this lead, else null. */
  jobId: Id | null;
  enteredBy: UserId | null;
  sample: boolean;
}

/**
 * Computed fields (`DealView`), warnings and thresholds are defined once, in
 * money.ts (Morgan), and re-exported here. They are never stored and never
 * trusted from a client.
 */
export type { DealView, Warning, WarningCode, Thresholds, MarginBand } from "./money.ts";

// ---------------------------------------------------------------------------
// Products. Store `products`: `p/{productId}`.
// ---------------------------------------------------------------------------

export type ProductCategory = "snack" | "drink" | "candy" | "other";
/** Florida divisor column: snacks and drinks are `food`. */
export type TaxKind = "food" | "other";

export interface Product {
  id: Id;
  name: string;
  brand: string;
  /** 8 to 14 digits, or null. */
  upc: string | null;
  /** As written on the pack, e.g. "1 oz". */
  size: string;
  category: ProductCategory;
  taxKind: TaxKind;
  /** One machine price per product (build plan §0). Null until the owner sets it. */
  vendPriceCents: Cents | null;
  /** Highest cost per unit the owner wants to pay, or null. */
  targetCostHc: Hc | null;
  /** Only https://images.openfoodfacts.org/... (CSP img-src), else null. */
  imageUrl: string | null;
  /** True when name, size or image came from Open Food Facts (credit ODbL). */
  fromOpenFoodFacts: boolean;
  createdAt: IsoTime;
  updatedAt: IsoTime;
  sample: boolean;
}

// ---------------------------------------------------------------------------
// Settings. Store `settings`, one key `settings` (strong, onlyIfMatch with retry).
// Never budgets (env vars, D5). Never the store-domain allow-list (server code, stores.ts).
// This is the one canonical shape: settings.ts (Leo) stores and validates it,
// money.ts (Morgan) reads it. A Settings value must be usable wherever money.ts
// expects MoneySettings (type check at the end of this file). settings.ts
// AppSettings should become an alias of this type (handoff to Leo).
// ---------------------------------------------------------------------------

export interface StoreSetting {
  /** Deal-format store name and the store's identity ("Sams Club"). Unique by normalizeStore(). */
  id: StoreId;
  /** Display name ("Sam's Club"). Plain text. */
  label: string;
  /** Membership this store needs, or null when none. */
  membershipName: string | null;
  /** D1: only Sam's Club is held today. */
  membershipHeld: boolean;
  /** Yearly fee, shown on its own line, never in cost per unit (D9). */
  membershipAnnualFeeCents: Cents | null;
  /** The owner shows an Annual Resale Certificate here, so purchase tax is 0. */
  usesResaleCertificate: boolean;
  /** Cost of a store run, shared by units; 0 until the owner enters one. */
  pickupTripCents: Cents;
  /** Order size that ships free, or null. */
  freeShippingThresholdCents: Cents | null;
}

/** One machine (D2), fees flat on the record. One county each; the divisor is stored, not derived at read time. */
export interface Machine {
  id: Id;
  name: string;
  /** County key ("seminole", "orange"). */
  county: string;
  /** County surtax in bps (Orange 50, Seminole 100: ASSUMPTION until checked on DR-15DSS). */
  surtaxBps: Bps;
  /** Florida vending divisor as a decimal string ("1.0726"), set by the server from surtaxBps on write. Not 1 + rate. */
  divisor: string;
  /** True only after the owner checks the divisor against Florida DOR form DR-15DSS. */
  divisorConfirmed: boolean;
  /** D3: 600 (6%). */
  cardFeeBps: Bps;
  cardFixedCents: Cents;
  /** D3: 10000 (100%). */
  cashlessShareBps: Bps;
  commissionBps: Bps;
  shrinkBps: Bps;
}

export interface Settings {
  /** Shape version; bump on a breaking change and migrate on read. */
  version: 1;
  stores: StoreSetting[];
  /** D2: two machines, Seminole and Orange. */
  machines: Machine[];
  /** Profit uses this machine's county and fees (build plan §0). */
  defaultMachineId: Id;
  thresholds: Thresholds;
  /** Null until the owner first saves. */
  updatedAt: IsoTime | null;
}

// ---------------------------------------------------------------------------
// Favorites, restock and alerts. Store `watch`: `w/{productId}`.
// The restock list is the favorites with restockQty > 0 (build plan §0).
// ---------------------------------------------------------------------------

export interface Watch {
  productId: Id;
  /** Whole units wanted for the next trip; 0 = favorite only. */
  restockQty: number;
  /** Alert when cost per unit falls to or below this, or null. */
  alertBelowHc: Hc | null;
  /** Alert when cost per unit drops by at least this share versus the previous best, or null. */
  alertDropBps: Bps | null;
  /** Stores to watch; null = all enabled stores. */
  stores: StoreId[] | null;
  createdAt: IsoTime;
  updatedAt: IsoTime;
}

/** Store `alerts`: `a/{isoTime}-{productId}`. Append-only. */
export interface Alert {
  id: string;
  productId: Id;
  productName: string;
  dealId: Id;
  store: StoreId;
  kind: "price_drop";
  previousBestHc: Hc | null;
  newCostHc: Hc;
  /** D13: profit per item at the default machine, or null without a machine price. */
  profitHc: Hc | null;
  createdAt: IsoTime;
  sample: boolean;
}

/** Store `push`: `s/{sha256(endpoint)}`. */
export interface PushRecord {
  /** The browser's PushSubscription JSON (endpoint, keys.p256dh, keys.auth). */
  subscription: { endpoint: string; expirationTime: number | null; keys: { p256dh: string; auth: string } };
  userId: UserId;
  createdAt: IsoTime;
}

// ---------------------------------------------------------------------------
// Deal search (ADR 0002). Store `deal-jobs` (strong):
// `job/{jobId}` (onlyIfNew) and `job/{jobId}/t/{productId}` (onlyIfMatch).
// ---------------------------------------------------------------------------

export interface DealJob {
  id: Id;
  userId: UserId;
  /** At most 10. */
  productIds: Id[];
  createdAt: IsoTime;
  reservedMicroUsd: MicroUsd;
  sample: boolean;
}

export type TaskStatus = "queued" | "starting" | "running" | "done" | "failed";

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  webSearches: number;
  costMicroUsd: MicroUsd;
}

export interface DealTask {
  jobId: Id;
  productId: Id;
  status: TaskStatus;
  reservedMicroUsd: MicroUsd;
  /** Claude turns so far (incl. pause_turn resumes; cap 3 resumes). */
  turns: number;
  /** Raw assistant content needed to resume, kept exactly; null before the first turn and after done. */
  checkpoint: unknown[] | null;
  usage: UsageTotals;
  /** IDs of leads written to `prices`. */
  dealIds: Id[];
  dropped: { productName: string; why: string }[];
  /** Short plain-text reason when failed, e.g. "sign-in expired". */
  error: string | null;
  startedAt: IsoTime | null;
  finishedAt: IsoTime | null;
  updatedAt: IsoTime;
}

// ---------------------------------------------------------------------------
// Agent Console (docs/06). Store `proposals` (strong): `prop/{proposalId}`.
// ---------------------------------------------------------------------------

export interface ProposalFile {
  path: string;
  action: "create" | "update" | "delete";
  /** Full UTF-8 file text ("" for delete). */
  content: string;
}

export type ProposalStatus = "pending" | "approving" | "committed" | "rejected" | "stale" | "expired" | "failed";

export interface Proposal {
  id: Id;
  /** Agent `name` from agents.json. */
  agent: string;
  conversationId: Id | null;
  title: string;
  summary: string;
  files: ProposalFile[];
  /** Commit SHA of the branch head when proposed. */
  baseSha: string;
  status: ProposalStatus;
  /** One-time CSRF nonce for Approve (docs/06 §3). */
  nonce: string;
  createdBy: UserId;
  createdAt: IsoTime;
  /** createdAt + 24 h. */
  expiresAt: IsoTime;
  decidedAt: IsoTime | null;
  decidedBy: UserId | null;
  commitSha: string | null;
  /** Short plain-text reason for stale or failed. */
  error: string | null;
}

/**
 * Store `conversations` (strong, ADR 0004): `c/{userId}/{conversationId}`.
 * One record per conversation, rewritten each turn with onlyIfMatch.
 */
export interface Conversation {
  id: Id;
  agent: string;
  userId: UserId;
  /** Anthropic message params, kept exactly as sent and received (thinking and search blocks included). */
  messages: unknown[];
  /** Completed owner turns; 30 is the cap, then a new conversation starts. */
  turns: number;
  closed: boolean;
  createdAt: IsoTime;
  updatedAt: IsoTime;
}

/** Store `usage` (strong + onlyIfMatch): `day/{yyyy-mm-dd}`, `month/{yyyy-mm}`, `user/{userId}/{yyyy-mm-dd}`. */
export interface UsageRecord extends UsageTotals {
  /** Reserved but not yet settled. */
  reservedMicroUsd: MicroUsd;
  messages: number;
  dealSearches: number;
  proposals: number;
  updatedAt: IsoTime;
}

// ---------------------------------------------------------------------------
// Errors. JSON body `{ error: ErrorCode, field?: string }`; never a stack trace,
// never an upstream body, never a secret.
// ---------------------------------------------------------------------------

export const ERROR_CODES = {
  // auth (Nora, ADR 0003)
  not_signed_in: 401,
  no_access: 403,
  step_up_required: 403,
  reauth_required: 403,
  auth_unavailable: 503,
  // request
  bad_origin: 403,
  bad_request: 400,
  invalid_field: 400,
  payload_too_large: 413,
  not_found: 404,
  method_not_allowed: 405,
  conflict: 409,
  rate_limited: 429,
  // money and agents
  budget_exceeded: 429,
  agents_disabled: 503,
  // proposals
  proposal_stale: 409,
  proposal_expired: 410,
  path_denied: 400,
  // anything else (fail closed)
  unavailable: 503,
  server_error: 500,
} as const;
export type ErrorCode = keyof typeof ERROR_CODES;

export interface ErrorBody {
  error: ErrorCode;
  /** Names the bad field on 400 `invalid_field`. */
  field?: string;
}

// ---------------------------------------------------------------------------
// Compile-time contract checks (npm run typecheck). They fail when a shape
// here and the shape money.ts reads drift apart.
// ---------------------------------------------------------------------------

type Assignable<T, U extends T> = U;
export type _SettingsFitsMoney = Assignable<MoneySettings, Settings>;
export type _DealFitsMoney = Assignable<DealInput, Deal>;
