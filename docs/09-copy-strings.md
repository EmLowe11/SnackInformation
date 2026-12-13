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
| `deals.empty` | No deals yet. Run a search from Items to find some. | Existing example |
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
| `auth.signup.password_hint` | At least 8 characters. A short phrase is easy to remember. |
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

The password-length hint is `ASSUMPTION:` until Nora sets the Supabase
minimum password length; the hint must match it.
