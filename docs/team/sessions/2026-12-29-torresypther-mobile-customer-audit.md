---
date: 2026-12-29
dev: torresypther
agent: claude-code
branch: xyp/customer-ux-fixes
features: [F2.1, F2.4, F2.7, F3.1, F5.6, F7.3, F9.1, F9.5]
---

# Mobile UI/UX audit, part 2: customer screens

## Goal
Audit the customer screens after the auth pages (part 1, `xyp/auth-ux-fixes`). Then fix findings 1–8, then 9–17, as the developer chose.

## Done
- Fixed 1–8:
  - 1: an errand on screen, open or finished, is all the screen shows; "Paid at the door" once delivered (`CustomerHomeView.tsx`, `ErrandTracker.tsx`).
  - 2: over the limit the budget hint and the Store step say why, and paying the store needs a chosen store (`order-steps.ts` `paysStore`, `newCustomerOverCapHint`). An edit from the review goes to the store question if the bigger budget opens it.
  - 3: countdown while the rider decides; a decline or timeout says so (`rider-lost.ts`).
  - 4: the place button shrinks on narrow phones (`AppHeader.tsx`).
  - 5: "Pick a rider" comes before the errand card.
  - 6: a saved place without a pin is offered and opens the map; "Where I am now" keeps the saved landmark within `shortTripMeters` of the saved pin.
  - 7: budget and landmark errors show under the field, which scrolls into view (`TextField` `revealOn`, `useRevealField` in `AppScreen.tsx`); Delivery's landmark too.
  - 8: order steps keep the normal gap between sections.
- Fixed 9–17:
  - 9: the title is "Your errand" once a rider is picked; the rider's short name shows once they accept (`suki_states`, ADR-045: never before); pins are named under the map (`features/map/PinKey.tsx`, shared with the rider's `JobMap`); a single rider is drawn as a motorbike, not as a coral pin like the drop-off (`map-html.ts`, `NorteMapNative.tsx`).
  - 10: Services → Shop opens the order form; "Phase 2" is "Soon".
  - 11: Delivery asks pickup before drop-off, and the promo code is a folded row at the end. Still one page.
  - 12: no "Riders ready now · Book" on Home while the account is on hold.
  - 13: shorter text ("Riders ready now"), and it may wrap.
  - 14: every tab has a label (`FloatingTabBar.tsx`, so the rider side too).
  - 15: a bin button on each suki card replaces press and hold (`sukis.tsx`; ADR-045 updated).
  - 16: basket / box icon on the item field instead of a search icon.
  - 17: Account: name, suki and vouchers share one "Your profile" card.
- Maestro flows look for "Request placed|Your errand", so a retry doesn't order twice. Not run.
- Deleted the finished `auth-ux-fixes` working copy; its branch is local and on GitHub.
- All findings (all fixed). "Code" = read in the code, not seen on screen.

Must fix
1. A delivered (or, by code, cancelled) errand opens with the new-order form, a Continue button over the rating card, and "Pay at the door" (`CustomerHomeView.tsx`, `showForm`).
2. Over the new-customer limit (ADR-033) the payment choice switches to "I'll pay the store myself" with no explanation, below Continue; it can be combined with "Rider picks the store" (`nextPaymentChoice`, `OrderSteps.tsx`).
3. A decline or no answer returns to "Pick a rider" with no reason on screen (a push covers it); no countdown while waiting (`request.tsx`, `handedBack`). Code.
4. The Home map's recenter button is cut off at 360 wide (`AppHeader.tsx`, `place` does not shrink).

Should fix
5. Rider list starts below the fold, after status, price and Cancel.
6. A saved place without a pin isn't offered at drop-off, though the error names it; "Where I am now" clears the saved landmark.
7. Step errors show away from the field; at 360x640 the budget box is off screen.
8. Section headings touch the content above on the order steps (steps return fragments, so the screen gap is lost).
9. Tracker: title stays "Request placed", rider not named, store and drop-off pins look the same.
10. Services: Shop "Order" goes to Home; "Phase 2" shown to customers.
11. Delivery is one long page, promo code before the required landmark.
12. An account on hold still sees "Riders are ready now / Book" on Home.

Nice to have
13. "Riders are ready now" is cut off at 360. 14. Only the active tab has a visible label. 15. Removing a suki needs press and hold. 16. Search icon on the item box. 17. Account has a section per row.

## Decisions
- A customer who pays the store must choose it (also when they pick that option under the limit). App rule only; the server still accepts such an order without a store.
- After a delivery or cancel the order form no longer comes back on the same screen; the next order starts from Home, Services or "Order this again".
- The pin set for a saved place is used for that order only, not saved to the place.

## Not done / loose ends
- All fixes committed and pushed 2026-12-29; PR to `staging` not opened yet. `WORKBOARD.md` will conflict with `xyp/auth-ux-fixes`: keep both lines.
- `.maestro/padeliver.yaml` taps "Padeliver" on Services, which has been called "Delivery" since #138: already broken before this work.
- "Message on Facebook" runs past its button at 360 wide when shown next to "Call Norte" (`ContactNorte.tsx`); seen, not fixed.
- Fake backend only: the voucher discount disappears after ordering (it never reserves one), and Activity is always empty.

## Verification
- Fake-backend web build walked with Playwright: most screens at 360x800; tabs and order form also at 360x640; Home and Delivery also at 440x956. No console errors.
- Not seen: a real phone, large text, the on-screen keyboard, Activity and Messages with entries, the native cancel dialog.
- After 1–8: mobile typecheck clean, lint 0 errors (243 warnings, limit 245), 610 mobile tests in 69 files pass. Shared, admin and SQL suites not run (unchanged).
- After 9–17: typecheck clean, lint 0 errors (243 warnings), 611 mobile tests in 69 files pass (1 new, single-rider marker), `check:tests` OK. Walked at 360x640 and 360x800, a Shop order to delivered and a Delivery order to accepted; no console errors. Not seen: the native map marker, the rider side (tab labels, job map, rider Home map).
- Fixes 1–8 walked again at 360x640 and 360x800. Not seen: a real decline or timeout, the keyboard opening on the field with the error.

## For Rendyll
- `request.tsx`, `CustomerHomeView.tsx` and `OrderSteps.tsx` changed; merge this before other order-flow work.
- Rider side changes too: tab labels, and your own position on the rider Home map is a motorbike marker.
