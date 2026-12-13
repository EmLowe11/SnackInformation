// GET /api/agents: the Console's agent list (docs/06 §1). Owner: Otto.
// super_admin at aal2 only. Public fields only: the system prompt never leaves the server.
import type { Config } from "@netlify/functions";
import { guarded } from "./_lib/auth.ts";
import { json } from "./_lib/http.ts";
import { listAgents, publicAgent } from "./_lib/agents.ts";
import { agentsEnabled } from "./_lib/claude.ts";

export default guarded({ need: "super_admin" }, async () => {
  return json({ enabled: agentsEnabled(), agents: listAgents().map(publicAgent) });
});

export const config: Config = {
  path: "/api/agents",
  method: ["GET"],
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ["ip", "domain"], action: "rate_limit" },
};
