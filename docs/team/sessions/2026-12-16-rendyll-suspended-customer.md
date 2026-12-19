# 2026-12-16 · Rendyll · suspended customer notice (F1.11)

Branch `fix/suspended-customer-notice` (from `staging`). App only, no migration.

## What changed
- A customer ops put on hold (`profiles.customer_status = 'suspended'`) used to learn only after filling in the
  whole request form, from the server's error. Now:
  - `CustomerProfile.onHold` is read with the profile (`customer-profile.ts`, helpers in `lib/customer-hold.ts`).
  - Home and Account show a notice: can't place new errands, errands under way carry on, contact Norte support.
  - `/request` (new request only, not an open errand) shows an "Account on hold" screen instead of the form.
  - The form re-reads the profile when it opens and after a refusal that says "account is on hold", so a hold
    set after sign-in shows up.
- Prototype: Account → About this build → "Try an account on hold" toggles it; the fake backend refuses new
  errands with the server's sentence while on.

## Tests
- New `apps/mobile/src/lib/customer-hold.test.ts` (4), including that the server still raises the sentence the app matches.
- Fixture-only edits in `customer-profile.test.ts` and `customer-persist.test.ts` (added `onHold: false`), logged in `TEST_CHANGES.md`.
- `pnpm test` (shared 599, mobile 330, admin 28), `check:tests` OK, mobile `tsc` clean apart from the stale `/sukis` route type.
- Checked in the browser prototype: notice on Home and Account, hold screen on Pabili, cleared after ending the hold.

## Loose ends
- Not tried on a phone or against hosted.
- A hold set while the app is open only shows on Home/Account after the next profile read (sign-in, opening the form, or a refused order).
