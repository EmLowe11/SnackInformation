# Flow spec: confirm a deal lead

Goal: the owner, standing in Sam's Club, turns an agent's lead into a real
price in under 15 seconds, one-handed.

Entry: Deals tab → lead card marked "Lead · not confirmed".

| Step | Screen | What the owner does | What the app does |
|---|---|---|---|
| 1 | Deals list | Taps a lead card (whole card is the target) | Opens Lead detail as a sheet |
| 2 | Lead detail | Reads price, pack count, store, "Checked 2 h ago", source link | Shows cost per unit (server math) and the source link |
| 3 | Lead detail | Taps **Open page** (optional) | Opens the retailer page in the browser; the app keeps state |
| 4 | Lead detail | Taps **Confirm price** (bottom, in thumb reach) | Shows a short form prefilled with the lead's price and count |
| 5 | Confirm form | Fixes the price if the shelf differs; taps **Save** | Saves as an owner-confirmed price; returns to the list with "Saved" toast |

States:
- **Offline:** Confirm still works; saves locally and shows "Will sync when
  online".
- **Price changed on shelf:** form shows the lead price as a hint, not a
  locked value.
- **Error saving:** "Couldn't save. Your entry is kept. Try again." with a
  Retry button.

Rules applied (from `docs/`): actions are on screens, not in the tab bar;
Confirm is 44×44+ and at the bottom; "Lead" is shown with a word and an icon,
not color alone; VoiceOver label on the card reads "Lead, Variety Pack 50
count, 15 dollars 98 at Sam's Club, not confirmed".
