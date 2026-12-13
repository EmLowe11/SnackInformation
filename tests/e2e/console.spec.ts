// Agent Console: every agent listed with name, model, personality and knowledge; chat through the
// Function (mock Claude); a proposal shown as a diff; Approve with the authenticator code commits
// once through the mocked GitHub API (tree → commit → ref); a refused path never becomes a proposal.
import { test, expect } from './helpers/fixtures.ts';
import { seededUsers } from './helpers/users.ts';
import { totpCode, msToNextStep } from './helpers/totp.ts';
import { mockUrls } from './helpers/env.ts';
import { readdirSync } from 'node:fs';

const AGENT_FILES = readdirSync('.claude/agents').filter((f) => f.endsWith('.md'));

test('lists every agent with its model, personality and knowledge', async ({ ownerPage: page }) => {
  await page.goto('/agents.html');
  const cards = page.locator('.agent-card');
  await expect(cards).toHaveCount(AGENT_FILES.length);
  for (const f of ['orchestrator', 'deal-finder', 'app-engineer']) {
    const card = page.locator(`.agent-card[data-agent="${f}"]`);
    await expect(card.locator('[data-field="model"]')).not.toBeEmpty();
    await expect(card.locator('[data-field="personality"]')).not.toBeEmpty();
    await expect(card.locator('[data-field="knowledge"]')).toContainText('knowledge/');
  }
  await expect(page.locator('[data-field="spend"]')).toBeVisible();
});

test('chat with an agent streams its reply', async ({ ownerPage: page }) => {
  await page.goto('/agents.html#chat/orchestrator');
  await page.locator('#msg').fill('Hello Grace');
  await page.getByRole('button', { name: /send/i }).click();
  await expect(page.locator('.chat-msg').last()).toContainText('recorded test reply');
});

test('propose → diff → Approve commits once through the GitHub API', async ({ ownerPage: page }) => {
  test.setTimeout(90_000);
  // Each project run proposes the same new file: remove it from the mock repo first.
  await fetch(`${mockUrls.github}/__mock/push`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ files: { 'docs/notes/restock-days.md': null }, message: 'test reset' }) });
  const callsBefore = ((await (await fetch(`${mockUrls.github}/__mock/calls`)).json()) as any[]).length;
  const before = await (await fetch(`${mockUrls.github}/__mock/head`)).json().catch(() => null);
  await page.goto('/agents.html#chat/app-engineer');
  await page.locator('#msg').fill('Please add a restock note [[fixture:console-propose]]');
  await page.getByRole('button', { name: /send/i }).click();
  const link = page.locator('.chat a.button', { hasText: /Add a restock note/ });
  await expect(link).toBeVisible({ timeout: 20_000 });
  await link.click();

  const file = page.locator('.diff__file[data-path="docs/notes/restock-days.md"]');
  await expect(file).toBeVisible();
  await expect(file.locator('.diff-line--add').first()).toContainText('# Restock days');
  await expect(file.locator('.diff-line--add .sr-only').first()).toHaveText(/Added/);

  await page.getByRole('button', { name: /^approve/i }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  // A wrong code is refused and nothing is committed.
  await dialog.locator('#totp').fill('000000');
  await dialog.locator('button[type="submit"]').click();
  await expect(dialog.locator('#totp-err')).toBeVisible();

  const owner = (await seededUsers()).owner;
  await page.waitForTimeout(msToNextStep() + 300); // a fresh code (the log-in used this step)
  await dialog.locator('#totp').fill(totpCode(owner.totpSecret));
  const submit = dialog.locator('button[type="submit"]');
  await submit.click();
  await submit.click({ timeout: 1000 }).catch(() => {}); // double click: still one commit
  await expect(page.locator('.banner--info', { hasText: /Approved/ })).toBeVisible({ timeout: 20_000 });

  const calls = (await (await fetch(`${mockUrls.github}/__mock/calls`)).json()) as any;
  const list: any[] = (Array.isArray(calls) ? calls : calls.calls).slice(callsBefore);
  const ops = list.map((c) => c.op ?? `${c.method} ${c.path}`);
  const commits = ops.filter((o) => /create-commit|POST .*\/git\/commits/.test(o));
  const refs = ops.filter((o) => /update-ref|PATCH .*\/git\/refs/.test(o));
  expect(commits.length, ops.join('\n')).toBe(1);
  expect(refs.length).toBe(1);
  const iTree = ops.findIndex((o) => /create-tree|POST .*\/git\/trees/.test(o));
  const iCommit = ops.findIndex((o) => /create-commit|POST .*\/git\/commits/.test(o));
  const iRef = ops.findIndex((o) => /update-ref|PATCH .*\/git\/refs/.test(o));
  expect(iTree).toBeGreaterThan(-1);
  expect(iTree).toBeLessThan(iCommit);
  expect(iCommit).toBeLessThan(iRef);
  const after = await (await fetch(`${mockUrls.github}/__mock/head`)).json();
  expect(JSON.stringify(after)).not.toBe(JSON.stringify(before));
});

test('a change to a protected path never becomes a proposal', async ({ ownerPage: page }) => {
  await page.goto('/agents.html#chat/app-engineer');
  await page.locator('#msg').fill('Edit the console [[fixture:console-blocked]]');
  await page.getByRole('button', { name: /send/i }).click();
  await expect(page.locator('.chat-msg').last()).toContainText(/can't be changed/);
  await expect(page.locator('.chat a.button', { hasText: /Change the Console/ })).toHaveCount(0);
});
