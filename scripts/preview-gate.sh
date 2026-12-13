#!/usr/bin/env bash
# Netlify build.ignore gate (S32, owner question Q26 working default).
# Exit 0 = SKIP this build. Exit 1 = BUILD it.
# Production always builds. A deploy preview or branch deploy that changes
# build or function code is skipped until a reviewer sets
# PREVIEW_GATE_APPROVED=true for that context in the Netlify UI.
# Fails closed: if the diff can't be computed, a non-production build is skipped.
# Rollback: delete PREVIEW_GATE_APPROVED, or revert this file and netlify.toml.
set -u

ctx="${CONTEXT:-}"
if [ "$ctx" = "production" ]; then exit 1; fi
if [ "$ctx" != "deploy-preview" ] && [ "$ctx" != "branch-deploy" ]; then
  # Unknown context (local, CLI): do not block.
  exit 1
fi
if [ "${PREVIEW_GATE_APPROVED:-}" = "true" ]; then exit 1; fi

head="${COMMIT_REF:-HEAD}"
base=""
if git rev-parse --verify -q origin/main >/dev/null 2>&1; then
  base="$(git merge-base "$head" origin/main 2>/dev/null || true)"
fi
if [ -z "$base" ] && [ -n "${CACHED_COMMIT_REF:-}" ]; then base="$CACHED_COMMIT_REF"; fi
if [ -z "$base" ]; then
  echo "preview-gate: cannot find a base commit; skipping this preview (fail closed)"
  exit 0
fi

changed="$(git diff --name-only "$base" "$head" 2>/dev/null)" || {
  echo "preview-gate: git diff failed; skipping this preview (fail closed)"
  exit 0
}

if printf '%s\n' "$changed" | grep -Eq '^(netlify/|netlify\.toml$|_headers$|_redirects$|package\.json$|package-lock\.json$|npm-shrinkwrap\.json$|yarn\.lock$|pnpm-lock\.yaml$|scripts/|\.github/)'; then
  echo "preview-gate: build or function files changed; no preview until security review passes (S32)"
  exit 0
fi
exit 1
