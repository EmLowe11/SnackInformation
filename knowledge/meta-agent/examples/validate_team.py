"""Validate the team's agent and skill files the way Claude Code reads them.
Run from anywhere:  python3 validate_team.py
Checks YAML parses (a bad parse fails silently in Claude Code), required fields,
name/file match, known fields only, skills exist and are preloadable, the
1,536-character description cap, colors, the team's tool rules, the Console-only
fields (display_name, personality, console_tools, knowledge), and that each agent
has a knowledge folder and a "Before you answer" section."""
import pathlib, sys, yaml

ROOT = pathlib.Path(__file__).resolve().parents[3]
AGENT_FIELDS = {"name", "description", "tools", "disallowedTools", "model", "permissionMode", "maxTurns", "autoCompactWindow",
                "skills", "mcpServers", "hooks", "memory", "background", "omitClaudeMd", "effort", "isolation", "color",
                "initialPrompt", "experimental", "display_name", "personality", "console_tools", "knowledge"}  # last four: Agent Console only
CONSOLE_TOOLS = {"web_search", "propose_change"}
COLORS = {"red", "blue", "green", "yellow", "purple", "orange", "pink", "cyan"}

def front(path):
    text = path.read_text()
    if not text.startswith("---\n"):
        raise ValueError("frontmatter must start on line 1")
    head, body = text[4:].split("\n---\n", 1)
    return yaml.safe_load(head), body

def check(agent_dir, skill_dir, knowledge_dir, need_knowledge=True):
    errs = []
    skills = {}
    for p in sorted(skill_dir.glob("*/SKILL.md")):
        fm, _ = front(p)
        if fm.get("name", p.parent.name) != p.parent.name: errs.append(f"{p}: name != folder")
        d = (fm.get("description") or "") + (fm.get("when_to_use") or "")
        if not d: errs.append(f"{p}: no description")
        if len(d) > 1536: errs.append(f"{p}: description {len(d)} > 1536")
        if fm.get("disable-model-invocation") is True: errs.append(f"{p}: can't be preloaded")
        skills[p.parent.name] = fm
    agents = {}
    for p in sorted(agent_dir.glob("*.md")):
        fm, body = front(p)
        name = fm.get("name")
        if name != p.stem: errs.append(f"{p}: name != file")
        if not fm.get("description"): errs.append(f"{p}: no description")
        for k in fm:
            if k not in AGENT_FIELDS: errs.append(f"{p}: unknown field {k} (Claude Code ignores it)")
        if fm.get("color") and fm["color"] not in COLORS: errs.append(f"{p}: bad color")
        for s in fm.get("skills") or []:
            if s not in skills: errs.append(f"{p}: missing skill {s}")
        tools = [t.strip() for t in str(fm.get("tools", "")).split(",")]
        if "Agent" in tools and name != "orchestrator": errs.append(f"{p}: only the orchestrator may have Agent")
        ct = fm.get("console_tools")
        if not isinstance(ct, list): errs.append(f"{p}: console_tools must be a list ([] is fine)"); ct = []
        for c in ct:
            if c not in CONSOLE_TOOLS: errs.append(f"{p}: unknown console tool {c}")
        if "web_search" in ct and "propose_change" in ct: errs.append(f"{p}: web_search with propose_change")
        if len(ct) > 1: errs.append(f"{p}: more than one console tool")
        dn = fm.get("display_name")
        if not dn: errs.append(f"{p}: no display_name")
        elif not str(fm.get("personality") or "").startswith(f"{dn}:"): errs.append(f"{p}: personality must start with '{dn}:'")
        if need_knowledge:
            folder = "jade" if name == "jade-vending-marketing" else name
            if fm.get("knowledge") != f"knowledge/{folder}": errs.append(f"{p}: knowledge must be 'knowledge/{folder}', got {fm.get('knowledge')!r}")
            k = knowledge_dir / folder
            if not (k / "docs").is_dir() or not (k / "examples").is_dir(): errs.append(f"{p}: knowledge/{folder}/docs and examples missing")
            if "## Before you answer" not in body or f"knowledge/{folder}/" not in body: errs.append(f"{p}: no 'Before you answer' section naming knowledge/{folder}/")
        agents[name] = fm
    return agents, skills, errs

if __name__ == "__main__":
    agents, skills, errs = check(ROOT / ".claude/agents", ROOT / ".claude/skills", ROOT / "knowledge")
    for e in errs: print("FAIL", e)
    print(f"{len(agents)} agents, {len(skills)} skills, {len(errs)} problems")
    sys.exit(1 if errs else 0)
