// Agent registry loader for the Console. Owner: Otto.
// agents.json is generated at build time by scripts/build-agents.mjs from
// .claude/agents/*.md and bundled into the functions through this static import
// (never published in dist/). System prompts stay server-side: only
// publicAgent() fields ever leave a function.

import registryJson from "../_generated/agents.json" with { type: "json" };
import { resolveEffort, resolveModel, type Effort, type ModelId } from "./claude.ts";

export interface AgentRecord {
  name: string;
  displayName: string;
  description: string;
  model: string;
  effort: string;
  personality: string;
  consoleTools: string[];
  knowledge: string | null;
  skills: string[];
  knowledgeFiles: string[];
  omittedKnowledgeFiles: string[];
  promptBytes: number;
  promptSha256: string;
  systemPrompt: string;
}

export interface Registry {
  version: number;
  agents: AgentRecord[];
}

export interface ResolvedAgent extends AgentRecord {
  modelId: ModelId;
  effortLevel: Effort;
}

export const AGENT_NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

let byName = new Map<string, ResolvedAgent>();

/** Re-checks every record at load: a bad one is dropped (fail closed), never served. */
export function loadRegistry(reg: Registry): Map<string, ResolvedAgent> {
  const out = new Map<string, ResolvedAgent>();
  for (const a of reg?.agents ?? []) {
    try {
      if (!AGENT_NAME.test(a.name)) throw new Error("bad name");
      const tools = new Set(a.consoleTools);
      for (const t of tools) if (t !== "web_search" && t !== "propose_change") throw new Error(`unknown tool ${t}`);
      if (tools.has("web_search") && tools.has("propose_change")) throw new Error("both console tools");
      if (typeof a.systemPrompt !== "string" || a.systemPrompt.length === 0) throw new Error("no prompt");
      out.set(a.name, { ...a, modelId: resolveModel(a.model), effortLevel: resolveEffort(a.effort) });
    } catch (e) {
      console.error(`agents: dropped ${String(a?.name).slice(0, 60)}: ${(e as Error).message}`);
    }
  }
  return out;
}

byName = loadRegistry(registryJson as unknown as Registry);

/** Test hook: replace the registry. */
export function setRegistryForTests(reg: Registry): void {
  byName = loadRegistry(reg);
}

export function getAgent(name: unknown): ResolvedAgent | null {
  if (typeof name !== "string" || !AGENT_NAME.test(name)) return null;
  return byName.get(name) ?? null;
}

export function listAgents(): ResolvedAgent[] {
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name));
}

/** The only agent fields that leave the server (docs/06 §1). */
export function publicAgent(a: ResolvedAgent) {
  return {
    name: a.name,
    displayName: a.displayName,
    description: a.description,
    model: a.model,
    modelId: a.modelId,
    effort: a.effortLevel,
    personality: a.personality,
    tools: [...a.consoleTools],
    knowledge: a.knowledge,
    knowledgeFiles: a.knowledgeFiles.length,
  };
}
