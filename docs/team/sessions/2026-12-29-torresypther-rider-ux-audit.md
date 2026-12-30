# 2026-12-29 · torresypther · Rider screens UI/UX audit and fixes

**Feature(s):** rider side (F1.8, F2.3, F5.2, F5.7, F6.4) · **Branch:** `xyp/rider-ux-fixes`, on top of `xyp/customer-ux-fixes` · **AI used:** Claude Code

Walked in the browser with sample data at 360x640: registration, Home, Jobs, one Shop job to delivered, dialogs,
Messages, Account, Credit, Delete account. Button depth also measured at 360x800. No console errors except one failed
sample image. Not seen: a real phone, the lock screen, a rider Delivery job, handoff code, offers, offline/failed loads, Pay online.

## Findings (all 15 fixed)

Must fix
1. Refusals on Accept use customer wording ("That rider can't cover… pick another one"): `friendly-errors.ts:38`, `errands.ts`.
2. Decline without a reason looks dead: field and error are below the fold of `DeclineJobDialog`.
3. ₱0 cash on hand means no Shop orders, and no screen says so (`CashOnHandCard`, `RiderHomeView`).

Should fix
4. Home with a request: Accept ends 1068 px down, on a 5-minute timer.
5. Active job: map and details come before the stage's main button (995 px; Done shopping 1166 px).
6. Pay pill shows the fee before commission (+₱65), delivered shows ₱58.40.
7. "Message on Facebook" overflows its button at 360 wide (`ContactNorte.tsx`).
8. "Documents" breaks as "Document / s" in the registration tracker.
9. Home on a job still shows the cash form with a second coral button.
10. Failed registration checks don't scroll to the field ("Check the highlighted fields.").

Nice to have
11. Jobs empty state says "Stay online" while offline.
12. "tap Refresh", but the button says "Send now" (`catalog.ts:21`).
13. Review: raw date `2027-01-01`, plate shown twice, documents newest first.
14. Approved review page: "Go to rider home" and "Back to home" do the same thing.
15. "Give this job back?" hides two of four reasons below the fold.

## What changed
- 1: `riderAcceptError` in `friendly-errors.ts`, used by `acceptErrand` and `acceptOffer`. The customer's wording is unchanged.
- 2: Decline is off until there is a reason; a server error shows above the button.
- 3: with ₱0 the cash card says what it costs, the field starts empty, and the map says "Set your cash below to get Shop orders."
- 4, 5: on Home the map shrinks for a request, and Accept sits above the job map (1068 to 542 px). In `ActiveJobCard` the
  steps and the stage come before customer, message and map (Start shopping 995 to 615, Done shopping 1166 to 786 px).
- 6: `riderJobPayCentavos` in `@norte/shared`: pills and the delivered message use the same after-commission amount.
- 7: the button reads "Facebook" everywhere, customer screens too. 8: tighter label padding in `StepProgress` (shared kit).
- 9: Home hides the cash card during a request or a job.
- 10: `DateField` got `revealOn`; Profile and Unit scroll to the first wrong field, other errors scroll to the top.
- 11 to 14: copy, date, order and duplicate button. 15: `OptionCard` got `compact`.

## For Rendyll
- No migration and no server change. Merge `xyp/customer-ux-fixes` first: this branch needs its `revealOn` and `PinKey`.

## Not done
- Not tried on a phone; Maestro flows read against the new order but not run.
- Accept refusals are covered by unit tests only: the sample data can't trigger them.
