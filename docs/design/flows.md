# Design: flows and screens (Wren, Wave 1)

Status: v1 for the build. Owner decisions: `docs/08-owner-decisions.md`.
Wording: Jade owns `src/strings/en.json`; this file gives string **keys** and
**length limits**. Looks: Sable owns `docs/design/visual.md` and
`src/css/*`; this file names **components** and Sable maps each to a class.
All money shown comes from server integers (cents; unit cost in hundredths of
a cent), formatted as `32¢` (under $1) or `$15.98`.

## 0. Rules for every screen

- Owner is in a store aisle, one hand free. Primary action sits in the bottom
  third. Tap targets 44x44 px minimum, 12 px apart. Layout works at 320 px
  wide and at 200% text (reflow, no clipping, no sideways scroll).
- Real `<button>`, `<a>`, `<label>`; one `<h1>` per screen; landmarks
  `header`, `nav`, `main`, `footer`. Icon-only buttons have an accessible name.
- Never color alone: savings and loss, lead and confirmed, sample and real
  each carry a word and an icon.
- Prices read for screen readers in full: "Cost per unit 38 cents. Profit per
  item 1 dollar 15." Each card has one `aria-label` summary (section 4).
- Errors say what happened and what to do; entries are kept; focus moves to
  the error; `aria-live="polite"` for progress and new alerts, `assertive`
  only for blocking errors.
- Sheets and dialogs: focus moves in, returns to the opener on close, Esc
  closes, no trap outside dialogs that need one (Approve keeps focus inside).
- Reduced motion: fades only. Reduced transparency: solid surfaces.
- Strings: `ASSUMPTION:` key names below are proposals; Jade may rename, then
  updates this file's keys in her review.

## 1. Information architecture

```
Header (all signed-in screens, sticky, glass)
  [Royal Replenish crest + "Snack Deal Finder"]      [How it works] [Resources] [Agents*]
  (* only for super_admin; on 320 px the three links fold into one "Menu" button
     that opens a sheet. Targets 44 px.)

Tab bar (floating glass, always visible, 4 tabs, no overflow)
  Deals | Favorites | Trip | Settings
  Badge: Favorites? no. Deals tab shows a count badge only for new price
  drops since last opened (word in label for VoiceOver: "Deals, 2 new drops").

Footer (end of content, above tab bar clearance)
  Royal Replenish, LLC · tagline · How it works · Resources · Log out
```

Alerts have no tab (4-tab limit by the build plan). They live as an **Alerts
sheet** opened from a bell button in the header (badge = new drops) and as
a banner on Deals. History opens from a deal card. Add Price is a floating
button on Deals, not a tab (HIG: actions are not tabs).

Public pages (no login, no business data): How it works, Resources. Login
screens show no tab bar. Role `user`: only the No access screen (+ Log out).

Navigation: tabs are top level; product detail and history push; entry forms,
alerts, menu and confirm use sheets; Approve is a dialog.

## 2. Flow goals and time budgets

| # | Flow | Goal | Budget |
|---|---|---|---|
| F1 | Find cheapest real cost | Pick a product, see ranked deals | 10 s, 3 taps |
| F2 | Add a price seen in a store | Save price from the aisle | 15 s, last store prefilled |
| F3 | Confirm a lead | Lead becomes a real price | 15 s |
| F4 | Run a deal search | Start, watch, review leads | 20 s to start; run is background |
| F5 | History and alerts | See trend, turn on alerts | 10 s |
| F6 | Favorites and restock | Star a product, set quantity | 8 s |
| F7 | Best trip | See where to go and what to buy | 5 s |
| F8 | Settings | Edit machine price, memberships, machines | 30 s |
| F9 | Log in / MFA | Back in the app | 15 s |
| F10 | Console: chat, diff, Approve | Review a change and approve | 60 s |

## 3. Screens

### 3.1 Deals (home tab)

Goal: see the cheapest real cost per product, fast. Entry: app opens here.

```
┌ 390 px ───────────────────────────────┐
│ [crest] Snack Deal Finder   [bell•][≡]│
│ Deals                                  │  h1
│ [ Search products…            ] [Find] │  search field + Find deals button
│ [All] [Confirmed] [Possible] [Sample]  │  filter chips (single choice)
│ ┌───────────────────────────────────┐ │
│ │ Doritos Nacho 50 ct          ☆    │ │  product name, favorite toggle
│ │ 38¢ each        Profit $1.15/item │ │  1. cost per unit  2. profit
│ │ Sam's Club · Pickup               │ │  3. store  5. shipping or pickup
│ │ $18.98 sale  (was $21.58) ↓12%    │ │  4. price now, regular, percent off
│ │ [Membership needed]  [Confirmed]  │ │  6. badges
│ │ Checked 2 hours ago   History ›   │ │  7. time checked
│ │ [      Open store page      ↗  ] │ │  8. Buy button, 44 px+
│ └───────────────────────────────────┘ │
│ ┌ Possible deal ────────────────────┐ │  dashed border + icon + word
│ │ …same fields… [Confirm price]     │ │
│ └───────────────────────────────────┘ │
│                                  (+)  │  Add price button, bottom right, 56 px
│ ╭ Deals  Favorites  Trip  Settings ╮  │
└───────────────────────────────────────┘
```

**Deal card field order (fixed, never reordered):**
1. Cost per unit (largest text) and Profit per item (same row; profit shows
   a "Low margin" word and icon under 25% (D10), never red alone)
2. Product name and pack ("Doritos Nacho 50 ct")
3. Store, then fulfillment: "Pickup", "Ships, $X", "Free shipping", or
   "Shipping unknown" (unknown ranks last)
4. Price now (sale), regular price (struck through with "was"), percent off
5. Badges: "Membership needed" (+ "You have it" or "You don't have it"), one
   status badge: **Confirmed**, **Possible deal**, or **Sample**
6. Checked time ("Checked 2 hours ago"); "Old price" word if over 14 days
7. History link (push)
8. Buy button "Open store page" (opens `target="_blank" rel="noopener noreferrer"`
   in a new tab, shows an "opens in a new tab" hint for VoiceOver) and, for
   leads only, **Confirm price** as the primary button above Buy.

Sort: cost per unit ascending; unknown shipping last; membership not held
is shown but grouped under "Needs a membership you don't have" (still visible).

Badge rules:
- **Confirmed:** check icon + word, solid card.
- **Possible deal:** question icon + "Possible deal: check the price", dashed
  card edge. Leads show **no** profit figure bolder than confirmed; cost per
  unit is shown but with "Not confirmed" beneath. Never counted in Trip.
- **Sample:** flask icon + "Sample". Sample data is dev only; chip appears
  only if samples exist.

States:
- **Loading:** 3 skeleton cards; `aria-busy`; status "Loading deals".
- **Empty (no products):** `deals.empty` + button **Add a price**; second
  line pointing to Find deals.
- **Empty (search no match):** `deals.no_match` "Nothing matches {query}." + **Clear search**.
- **Error:** inline card `error.load` + **Try again**; keeps last list if any.
- **Offline:** banner `offline.banner` (age of data); list shows last saved
  deals; Find deals, Confirm and Buy disabled with the reason text
  ("Needs a connection"), Add price still works and queues
  (`offline.queued`). Disabled buttons stay visible with `aria-disabled` and
  the reason in text (not hidden).
- **Success:** toast `toast.saved` in the live region, 3 s, with Undo for add price.

### 3.2 Product search and pick

Goal: pick one product (or add one) in 3 taps. Used by Add price, Favorites
and Find deals.

```
┌ sheet: Pick a product ────────────────┐
│ [ Search or scan code…        ] [x]   │  type="search", inputmode="search"
│ Recent                                 │
│  Doritos Nacho 50 ct                   │  each row 56 px
│  Coke 12 oz 24 ct                      │
│ ─────────────────────────────          │
│  [ + Add "{query}" as a new product ]  │  always last row
└────────────────────────────────────────┘
```
New product mini-form: Name, Pack count, Machine price (`inputmode="decimal"`,
default from settings or blank), optional UPC (`inputmode="numeric"`; if given
the app looks it up and prefills, never overwrites typed values).
States: loading (rows skeleton), empty ("No products yet. Add your first."),
error (`error.load`), offline (search works on cached list; new product queues).
Limits: query 60 chars; product name 60.

### 3.3 Add price (F2, sheet from the (+) button)

Order of fields (thumb order: most-needed first, Save at the bottom):
1. Product (picker row, prefilled if opened from a card)
2. Price `$` (`inputmode="decimal"`, autofocus, numeric keypad)
3. Pack count (`inputmode="numeric"`)
4. Store (select, **last store prefilled**)
5. Shipping: segmented Pickup / Free / Cost; Cost reveals `$` field
6. Regular price (optional, collapsed under "More")
7. Link (optional, `type="url"`, under "More")
**Save price** (bottom, full width, 48 px). Inline validation on blur: price
over 0, count at least 1. Live preview line under the price: "About 38¢ each"
(from the server preview call when online; "Saved, we'll work out the cost
when you're online" offline). Nothing is lost on error; the sheet stays
open. Success: sheet closes, toast, the card scrolls into view and is focused.
Price drop detected: toast adds "Down 12%".

### 3.4 Confirm a lead (F3)

As in `knowledge/ux-designer-apple-hig/examples/flow-confirm-a-deal.md`.
Deals card **Confirm price** opens the Add price sheet prefilled from the lead
(price shown also as a hint "Lead said $18.98"). Save marks it Confirmed.
Reject: **Not right** (secondary) removes the lead from the list after a
confirm dialog "Remove this lead?" (undo toast). Errors: `error.save`.

### 3.5 Find deals (F4, costs money)

Button **Find deals** on Deals. Opens a sheet:
```
┌ sheet: Find deals ────────────────────┐
│ Product: Doritos Nacho 50 ct  [change]│
│ Stores: Sam's Club, Costco, … (list)  │
│ Cost: about {estimate} for this search│  required, from the server
│ Used this month: {spent} of {limit}   │
│ [ Cancel ]          [ Find deals ]    │
└───────────────────────────────────────┘
```
A paid action: the sheet always shows the estimate before Start. After
Start: progress card with step text in a live region ("Checking Costco, 2 of
4"), **Stop** button, and the page can be left; a banner reappears on return.
Result: leads appear on Deals as **Possible deal** with a "N new leads"
toast. States: budget reached (`search.budget_hit`, Start disabled with the
reason), already running ("A search is running. Open it."), error
(`search.error` + Try again; partial leads kept), offline (disabled with the
reason). Not shown to a `user`.

### 3.6 History and alert opt-in (F5)

Push from a card's History link.
```
┌ ‹ Deals    Doritos Nacho 50 ct ───────┐
│ Lowest ever 36¢ · Today 38¢ · Avg 41¢ │  three facts, words not just color
│ ┌ chart: cost per unit over time ───┐ │  line chart with text summary below
│ └───────────────────────────────────┘ │
│ Table (always present, chart is a    │
│ visual aid): Date · Store · Price ·  │
│ Each · Confirmed or Possible          │
│ ───────────────────────────────────── │
│ Price drop alert                      │
│ [ ] Tell me when it drops below [32¢] │  switch + threshold field
│ [ Turn on alerts ] (first time only)  │  push permission, tap only
└───────────────────────────────────────┘
```
Alert opt-in: **Turn on alerts** (`alerts.permission_button`) asks the browser
permission only after the tap. Pre-install on iPhone: explain "Add to Home
Screen first" with the 3-step how-to (Share, Add to Home Screen, open it)
instead of the button. Denied: explain how to turn on in Settings app (text).
States: loading skeleton; empty "No history yet. Add a price to start one.";
one point only: chart hidden, table shown; error; offline shows cached
history with age.

### 3.7 Alerts sheet (bell in header)

List newest first; each row one line in the alert format (`alerts.row`:
"{product} at {store}: now {unitCost} a unit (down {pct}%)"), time, tap opens
the deal. Mark all read at the bottom. Empty: `alerts.empty`. Error: Try again.
Offline: cached list, age. New alert while open: announced politely.
Settings link at bottom: "Alert settings" (threshold defaults, push on/off).

### 3.8 Favorites (tab)

List of starred products with quantity stepper (restock quantity `restockQty`,
0 to 999, "Need: 4 cases" wording is Jade's) and the current best unit cost.
Row targets: stepper buttons 44 px, minus and plus labeled "Fewer {product}",
"More {product}". Add: **Add a favorite** opens the picker. Swipe is never
the only way: each row has a "Remove" button in a row menu.
States: loading; empty `favorites.empty` + **Add a favorite**; error;
offline (view and quantity edits queue).

### 3.9 Trip (tab, F7)

Goal: where to shop, and what to buy there. Built from favorites (quantity).
```
Trip
Best trip: Sam's Club              h2
Covers 7 of 9 on your list · about $142.30 for whole packs
 Doritos Nacho 50 ct  × 2 packs   $37.96
 …
Not covered (2): Red Bull 24 ct, Cheese Crackers 40 ct
Other options  ›   (second and third trips, same format)
Needs a membership you don't have (shown, not counted): Costco …
[ Open store page ]  per row
```
Ranking: most list items covered, then least total for whole packs;
memberships the owner does not hold are listed but excluded. Leads are
not used (confirmed prices only); a note says how many leads were skipped.
States: empty list `trip.empty` + **Go to Favorites**; no price for any
item "Add prices first"; loading; error; offline cached with age.

### 3.10 Settings (tab, F8)

Sections (each a heading, rows 56 px, edit in place, **Save** sticky bottom):
1. Machines: Seminole and Orange (default machine radio). Each: name, county,
   card fee % (default 6), cashless share, commission, shrink. Tax divisor
   shown read-only with note "Check against Florida DOR form DR-15DSS."
2. Memberships: toggle per store (Sam's Club on). Fee shown separately (D9).
3. Machine price per product: link to product list (edit price inline).
4. Alerts: push on/off, default drop threshold, "Include profit in alerts" (D13).
5. Account: email, role, **Log out**, **Log out on all devices**.
6. Install: Add to Home Screen how-to (iPhone) or Install button (Android).
7. Search spend (super_admin): spent today/this month vs limits, read only.
Inline validation; `ASSUMPTION:` default values are labeled "Starting value".
Settings writes can conflict (`onlyIfMatch`): on conflict show
`error.conflict` "Changed on another device. Reload to see it." with Reload
button; typed values kept in the form.
States: loading; error (Try again); offline (read-only, "Needs a connection to save").

### 3.11 How it works and Resources (public)

Header and footer only, no tab bar if not signed in; with tab bar if signed in.
How it works: sections from `how-it-works.json`: heading, one short paragraph,
optional numbered steps. Resources: grouped list (Sources, Services, Stores);
each link row 56 px, name + short note, opens in a new tab with "(opens in a
new tab)" in the accessible name. Empty/error: static files, so only offline
applies (served from cache; banner).

### 3.12 Auth screens and MFA (F9)

Full specs: `knowledge/ux-designer-apple-hig/examples/flow-login.md`. Summary
and additions for this build:
- Screens: Log in, Sign up, Check your email, Forgot password, Set new
  password, No access (role `user`), MFA setup, MFA step-up code.
- No tab bar. Primary button bottom, 48 px. Password show/hide button named
  "Show password". Autocomplete as in the flow doc. Password hint says **12
  characters** (ADR 0003 §9).
- **MFA setup** (first `super_admin` sign-in): QR + the secret as text with
  a Copy button, 6-digit field, **Turn on** button. Error `auth.mfa.wrong_code`.
- **Step-up** (redirect `/login.html#mfa?next=`): 6-digit field with
  `autocomplete="one-time-code"`, `inputmode="numeric"`, **Continue**; returns
  to the same screen. Every `super_admin` session needs aal2 (Q24 default).
- States: loading (button shows "Logging in…", disabled, fields kept), error
  (one message under the form, focus moves, fields kept), offline
  (`auth.error.network`), session expired banner `auth.session_expired`.
- No account enumeration: Forgot always says the same line.
- A signed-in `user` sees No access, never the tab bar.

### 3.13 Console (Agents page, `super_admin` only)

Header link "Agents". Not a tab (4-tab limit). Full-screen with a back arrow.
Never shows to a `user` (`auth.agents.no_access` if reached by URL).

**Agent list:** card per agent: name (Wren), job one line, model, personality
one line, knowledge folder name. Tap opens chat. Top strip: spend today and
this month vs limit, proposals waiting (link). States: loading, empty
`console.empty`, error, offline ("Needs a connection").

**Chat:** messages in a live region (`aria-live="polite"`, text only, never
HTML). Composer pinned bottom: multi-line field + **Send** (44 px). Streaming
shows "Wren is writing…" and a **Stop** button. Limits: 30-turn cap shown as
"Turn 12 of 30"; at cap: `console.turn_cap` + **Start a new chat**. Errors:
refusal text, max tokens ("The answer was cut off. Ask it to continue."),
budget hit (disabled composer with the reason), kill switch (`console.disabled`),
offline. A proposal arrives as a card "Proposed change: {title}, {n} files"
with **Review change**.

**Diff review:** header: title, files list, base commit short sha. Each
file: path, then lines with a **gutter word and symbol**: "Added +" and
"Removed −" (not color alone; screen reader reads "Added:" or "Removed:"
before each changed line via visually hidden text). Long lines wrap; code in
horizontally scrollable `pre` with `tabindex="0"` and a label. Blocked paths
(S22 policy) show "Not allowed: {path}" and Approve is disabled with the
reason. Stale base: `console.stale` "The code changed since this was
proposed. Ask the agent to redo it." Buttons at the bottom: **Reject**
(secondary) and **Approve and deploy** (primary, opens the dialog; never
commits directly).

**Approve dialog (`role="dialog"`, `aria-modal`, focus trapped, Esc closes):**
```
Approve and deploy?
Commits {n} files to main. This goes live after Netlify builds.
Files: …(count, expandable)
6-digit code [______]   (one-time-code, numeric)
[ Cancel ]            [ Approve and deploy ]
```
Approve is disabled until 6 digits are typed, and while the request runs
(double tap = one commit; button shows "Approving…"). Success: dialog is
replaced with `console.approved` + commit short sha + **Done**. Errors in the
dialog, code kept cleared: wrong code (`auth.mfa.wrong_code`), expired
step-up, stale base, policy block, already approved ("Already approved"),
network ("We couldn't tell if it saved. Check the proposal list before trying
again.", button becomes **Check status**). Focus returns to the Review button.

## 4. Accessible card summary (VoiceOver)

"Doritos Nacho 50 count. Cost per unit 38 cents. Profit per item 1 dollar 15.
Sam's Club, pickup. 18 dollars 98, was 21 dollars 58, down 12 percent.
Membership needed, you have it. Confirmed. Checked 2 hours ago." Leads begin
with "Possible deal, not confirmed." Samples begin with "Sample."

## 5. Component names (for Sable's class list and Leo)

`app-header`, `tab-bar`, `app-footer`, `deal-card` (`--lead`, `--sample`),
`badge` (`--confirmed`, `--possible`, `--sample`, `--member`, `--lowmargin`),
`price-row`, `chip`, `sheet`, `dialog`, `toast`, `banner` (`--offline`,
`--error`, `--info`), `skeleton`, `empty-state`, `field`, `button`
(`--primary`, `--secondary`, `--danger`, `--buy`), `stepper`, `switch`,
`diff-line` (`--add`, `--del`), `chat-msg`, `agent-card`, `fab`.
String keys: dotted namespaces `app.* home.* action.* deals.* lead.* trip.*
favorites.* history.* alerts.* settings.* search.* offline.* error.* toast.*
auth.* console.* how.* resources.*`. Builders render text with `textContent`.

## 6. Length limits for Jade (characters, English; must fit at 320 px, 200% text)

| Where | Limit |
|---|---|
| Tab label | 9 (one word) |
| Button | 24 (verb first) |
| Chip and badge | 22 |
| Screen title (h1) | 28 |
| Card product name (shown) | 40, then truncate with full name in the label |
| Toast | 60 |
| Banner | 90 |
| Empty-state title / body | 30 / 90 |
| Error (what + what to do) | 110 |
| Field label / hint | 24 / 70 |
| Alert row (in app) | 100 |
| Push title / body | 40 / 110 |
| Dialog title / body | 40 / 140 |
| Console: agent personality line | 80 |
| Section heading (How it works) | 40; paragraph 280; step 140 |
| Resources link name / note | 40 / 80 |

## 7. Open points

- ASSUMPTION: Alerts is a header sheet, Agents is a header link, because the
  build plan fixes 4 tabs (Deals, Favorites, Trip, Settings). Knowledge note
  `hig-tab-bars.md` proposes 5 tabs (Items, Alerts, Agents); this plan
  supersedes it for v1.
- ASSUMPTION: filter chips and "Needs a membership you don't have" grouping
  are v1; no sort picker.
- Chart library: none needed; a simple SVG line is enough (Leo).
