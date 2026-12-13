// The ONLY module that imports @netlify/blobs (S31; a unit test fails on any other import).
//
//   production      -> getStore(name)         site-wide store
//   deploy-preview  -> getDeployStore(name)   deploy-scoped, starts empty (Vera B21)
//   branch-deploy   -> getDeployStore(name)
//   dev             -> getStore(name)         local sandbox under `netlify dev`, or the
//                                             in-memory backend installed by tests
//   missing/unknown -> throws StoreUnavailableError (callers answer 503)
//
// ASSUMPTION: deploy-scoped stores give strong reads per call and the option
// field names are as typed in @netlify/blobs 11.1.13. Confirm on the first deploy preview.
// Fallback if not: a site-wide store named `dp-${deployId}-${name}`.
import { getDeployStore, getStore } from "@netlify/blobs";
import { deployContextName, type DeployContextLike } from "./upstream.ts";

export const STORE_NAMES = [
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
export type StoreName = (typeof STORE_NAMES)[number];

export interface OpenStoreOptions {
  /** "strong" for deal-jobs, proposals, settings and usage (ADR 0001). */
  consistency?: "eventual" | "strong";
}

export class StoreUnavailableError extends Error {
  readonly status = 503;
  readonly code = "store_unavailable";
  constructor(message: string) {
    super(message);
    this.name = "StoreUnavailableError";
  }
}

/** The part of a Blobs store the app uses. Tests may supply any object with these. */
export type BlobStore = ReturnType<typeof getStore>;

type MemoryFactory = (name: string, opts: OpenStoreOptions) => BlobStore;
let memoryFactory: MemoryFactory | null = null;

/**
 * Tests: use this factory instead of Netlify for the "dev" context ONLY.
 * Production, preview and branch contexts never use it, even if it is set.
 */
export function installMemoryBackend(factory: MemoryFactory | null): void {
  memoryFactory = factory;
}

export function openStore(name: StoreName, context: DeployContextLike | undefined | null, opts: OpenStoreOptions = {}): BlobStore {
  if (!(STORE_NAMES as readonly string[]).includes(name)) {
    throw new StoreUnavailableError("unknown store");
  }
  const ctx = deployContextName(context);
  const consistency = opts.consistency;

  switch (ctx) {
    case "production":
      return consistency ? getStore({ name, consistency }) : getStore({ name });
    case "deploy-preview":
    case "branch-deploy":
      return consistency ? getDeployStore({ name, consistency }) : getDeployStore({ name });
    case "dev":
      if (memoryFactory) return memoryFactory(name, opts);
      return consistency ? getStore({ name, consistency }) : getStore({ name });
    default:
      throw new StoreUnavailableError("unknown deploy context");
  }
}
