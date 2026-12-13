// STUB (Iris, Wave 1). Owner: Kai (pwa-mobile-expert), Wave 2.
// Web Push for price-drop alerts. queueAlertSend calls the background function
// /api/alert-send at APP_ORIGIN (never the Host header) with the user's token in
// Authorization: Bearer and x-internal-secret (ADR 0002 pattern). sendToAll runs
// inside alert-send and deletes subscriptions that answer 404 or 410.
import type { Context } from "@netlify/functions";

export interface QueueAlertSendInput {
  alertId: string;
  /** The caller's verified access token, forwarded to the background function. Never logged. */
  token: string;
}

export interface QueueResult {
  queued: boolean;
  /** Short reason when not queued, e.g. "stub", "push_not_configured". */
  reason?: string;
}

/**
 * Wave 1 stub: never throws and queues nothing, so price writes in Leo's code
 * work before Kai's version lands. A price write must not fail because push did.
 */
export async function queueAlertSend(_input: QueueAlertSendInput, _context: Context): Promise<QueueResult> {
  return { queued: false, reason: "stub" };
}

export interface SendSummary {
  sent: number;
  removed: number;
  failed: number;
}

export async function sendToAll(_payload: { title: string; body: string; url: string }, _context: Context): Promise<SendSummary> {
  throw new Error("not implemented: push.ts sendToAll (Kai, Wave 2)");
}
