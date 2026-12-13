# 09 — App wording (strings list)

Owner: Jade (`jade-vending-marketing`). The app keeps every user-facing string
in one strings file built from this list, so the wording changes in one place.
Voice: plain, short, calm, numbers first, no hype, no exclamation marks
(`knowledge/jade/brand-voice-and-copywriting.md`). Length limits are agreed
with Wren. Saved 2026-12-13 for owner work item A18; Jade's copy is
`knowledge/jade/2026-12-13-approved-app-wording.md`.

Status key: **Approved** = the owner approved this exact text ·
**Approved idea** = the owner approved the idea, but the exact text wasn't
saved, so this text is rebuilt and needs a yes · **New** = written today,
needs the owner's OK before launch.

## Home screen and install (D12)

| Key | Text | Status |
|---|---|---|
| `app.name` | Snack Deal Finder | Approved |
| `home.headline` | Know your cost before you buy | **Approved (D12)** |
| `home.description` | Real cost per unit and profit per item, with price history and a link to buy. | **Approved (D12)** |
| `brand.tagline` | Where Convenience Reigns Supreme | Approved (brand files; never "Convience") |

## Price alerts (D13)

| Key | Text | Status |
|---|---|---|
| `push.drop.title` | Price drop: {product} | Existing example; product first, 40 characters or fewer |
| `push.drop.body` | {price} at {store}, down {pct}%. That's {unitCost} each. | Existing example |
| `push.drop.body_profit` | {price} at {store}, down {pct}%. {unitCost} each, about {profit} profit per item. | **Approved idea (D13)**; uses the machine's county and card fee |
| `push.lead.title` | Possible deal: {product} at {store} | Existing example; "possible" until the owner confirms |
| `alerts.empty` | No price drops yet. We'll let you know when something you stock gets cheaper. | Existing example |
| `alerts.permission_button` | Turn on price alerts | Existing example; shown only after a tap (iPhone rule) |

Money format: `32¢` under $1, `$15.98` from $1 up. A lead is never called a price.

## Tap labels (buttons)

| Key | Text | Status |
|---|---|---|
| `action.add_price` | Add price | Existing (brand skill) |
| `action.confirm_lead` | Confirm price | New |
| `action.open_store` | Open store page | New |
| `action.run_search` | Find deals | New |
| `action.turn_on_alerts` | Turn on alerts | Existing (brand skill) |
| `action.approve` | Approve and deploy | Existing (brand skill) |
| `action.retry` | Try again | Existing example |

## Other states

| Key | Text | Status |
|---|---|---|
| `deals.empty` | No deals yet. Tap Find deals, or add a price you saw. | **New** (the old text pointed to an Items tab that no longer exists) |
| `offline.banner` | You're offline. Showing prices from {time}. | Existing example |
| `error.save` | Couldn't save. Your entry is kept. Try again. | Existing example |
| `lead.badge` | Possible deal: check the price | Existing (brand skill) |

## Login and accounts (Supabase Auth, D7)

All **New**. Rules (ADR 0003 §9): never say whether an email has an account,
and never say which part of a login was wrong.

| Key | Text |
|---|---|
| `auth.login.title` | Log in |
| `auth.login.email` | Email |
| `auth.login.password` | Password |
| `auth.login.button` | Log in |
| `auth.login.google` | Continue with Google |
| `auth.login.forgot_link` | Forgot password? |
| `auth.login.to_signup` | New here? Create an account |
| `auth.signup.title` | Create an account |
| `auth.signup.password_hint` | At least 12 characters. A short phrase is easy to remember. (Fixed from 8, ADR 0003 §9) |
| `auth.signup.button` | Create account |
| `auth.signup.to_login` | Have an account? Log in |
| `auth.check_email.title` | Check your email |
| `auth.check_email.body` | Look in {email} for a link to finish. It can take a few minutes. Check spam too. |
| `auth.forgot.title` | Reset your password |
| `auth.forgot.body` | Enter your email. If it has an account, we'll send a reset link. |
| `auth.forgot.button` | Send reset link |
| `auth.forgot.sent` | If that email has an account, a reset link is on its way. |
| `auth.reset.title` | Set a new password |
| `auth.reset.button` | Save new password |
| `auth.reset.done` | Password saved. You're logged in. |
| `auth.logout.button` | Log out |
| `auth.logout.everywhere` | Log out on all devices |
| `auth.error.login` | That email and password don't match. Try again, or reset your password. |
| `auth.error.link_expired` | That link has expired or was already used. Ask for a new one. |
| `auth.error.google` | Google sign-in didn't finish. Try again. |
| `auth.error.too_many` | Too many tries. Wait a minute, then try again. |
| `auth.error.network` | Can't reach the server. Check your signal and try again. |
| `auth.error.weak_password` | Pick a longer password. |
| `auth.no_access.title` | You don't have access yet |
| `auth.no_access.body` | Your account works, but this app is for Royal Replenish staff. Ask the owner to give you access. |
| `auth.agents.no_access` | Only the owner can use the Agents page. |
| `auth.session_expired` | You were logged out. Log in again to keep going. |
| `auth.mfa.setup_title` | Protect Approve with a code |
| `auth.mfa.setup_body` | Scan this with an authenticator app, then enter the 6-digit code. |
| `auth.mfa.prompt` | Enter the 6-digit code from your authenticator app to approve. |
| `auth.mfa.wrong_code` | That code didn't work. Codes change every 30 seconds. Try the new one. |

The password-length hint (12) is `ASSUMPTION:` until Nora sets the Supabase
minimum password length; the hint must match it.

## Wave 1 build (2026-12-13)

The strings file is `src/strings/en.json`: one flat file, dotted keys, `{name}`
placeholders, rendered with `textContent` only. Money and times arrive
formatted from Leo's formatter. How it works: `src/content/how-it-works.json`.
Resources: `data/resources.json` (public, no business data).

**Status:** every key not in the tables above is **New** and needs the owner's
OK before launch. That covers deals, deal-card labels, warnings, price entry,
find deals, history, favorites, trip, settings, alerts (in-app), toasts,
offline, install, errors, MFA, `console.*`, `how.*` and `resources.*`.

**Key groups:** `app brand home nav header footer loading search deals deal lead
action price find history favorites trip settings alerts push warning toast
offline install error auth console how resources`. Wren's `docs/design/flows.md`
§5 lists `trips.*`; the file uses `trip.*`. Wren's `search.*` covers both
product search and the paid search (`search.budget_hit`, `search.error`).

**Length limits** are Wren's (flows.md §6): tab 9, button 24, chip/badge 22,
title 28, toast 60, banner 90, error 110, field label 24 and hint 70, alert row 100,
push 40/110, dialog 40/140. Not machine-checked yet (see handoffs).

**Rules kept:** no exclamation marks; never "best" or "#1"; no health words;
a lead is never called a price; `warning.*` texts take thresholds as
placeholders so they match settings; Approve text names the commit and the
build, not "deploy" alone.

**Open for the owner:** exact D13 profit alert text; the 12 warning texts
(`warning.*`, including `free_shipping_needs_order`); all login wording.
