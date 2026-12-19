---
date: 2026-12-19
dev: Rendyll
agent: claude-code
branch: feat/F7.4-support-contact
features: [F7.4]
---

# Support contact (pilot-safety PR 4)

## Goal
The app tells people to "contact Norte" in several places (a job past give-back, a suspended rider, a customer on hold,
closed top-ups) with no way to do it. Give ops a place to set a support phone and/or Facebook link, and show it as buttons.

## Done
- Migration `20251226090000_support_contact.sql`:
  - `payment_settings.support_phone` (`09XXXXXXXXX`) and `support_facebook_url` (`https://www.facebook.com/…`, `https://facebook.com/…` or `https://m.me/…`, printable ASCII, ≤ 200), each with a named check;
  - `admin_set_support_contact(admin, phone, link)`: service only, `assert_admin_actor`, blank clears;
  - `support_contact()`: returns just those two values and is the **first function anon may run** (the code screen is before sign-in).
- SQL `supabase/tests/support_contact.test.sql` (26): grants, return shape, anon can't read `payment_settings`, phone/link rules incl. `javascript:`, userinfo, look-alikes, non-ASCII spaces, the table checks on their own, blank clears.
- `permission_matrix.test.sql`: rows for both functions; the "no anon function" check now allows exactly `support_contact()` (logged in `TEST_CHANGES.md`).
- `packages/shared/src/domain/support-contact.ts` (+ test): the same rules, `supportContactProblem` for the admin form, `supportActions` → `tel:+63…` first, then the link; a value failing the rules is dropped, never linked.
- Admin: **Settings → Support contact** card (`support-contact-form.tsx`, `settings/actions.ts`, `fetchSupportContact` / `saveSupportContact` in `lib/admin/credit.ts`).
- App:
  - `src/lib/support-contact.ts` (+ test): reads `support_contact()`, keeps the last values on the phone for offline use, at most one read per 10 minutes;
  - `ContactNorte` / `HelpSection` (`src/features/shared/ContactNorte.tsx`);
  - shown on: both Account screens (Help section), the code screen once Resend is available, the privacy notice, the customer on-hold notice, a customer errand that can no longer be cancelled, a rider job past give-back, closed top-ups, a suspended or rejected rider review;
  - the prototype backend returns a sample contact.

## Decisions
- Values live on `payment_settings` (one row, already the ops settings row) rather than a new table.
- Links are limited to Facebook pages and Messenger; no other site, no email.
- Nothing shows until ops enters a value, so shipping the build before ops sets one is harmless.

## Not done / loose ends
- Migration not on hosted. Until it is, the app's read fails and no button shows (no error is shown).
- Ops still has to enter a real number or page.
- Not tried on a phone (does `tel:` open the dialer; does `m.me` open Messenger).

## Verification
- `node scripts/test-db-hosted.mjs --with-migration …` (rolled back): `support_contact` 26/26, `permission_matrix` 11/11. After merging #78: all 37 SQL files pass with `20251225090000` and `20251226090000` applied, once `rider_trust_lock`'s "anon can execute nothing" check allowed `support_contact()` (logged in TEST_CHANGES).
- Unit: shared `support-contact` 8, mobile `support-contact` 7. `pnpm verify` passes (shared 637, mobile 358, admin 28; admin build and Android bundle); the first run hit a 5 s timeout in `commission-rate.test.ts` while Metro ran alongside, rerun alone it passed.
- Browser prototype: Call Norte / Message on Facebook on the code screen (once Resend is available), the customer Account Help section and the on-hold notice. The rider job card, customer errand card, credit, review and privacy screens were not opened.
- rls-reviewer: nothing blocking; its test and naming suggestions applied.

## For the other dev
- After merging, push `20251226090000` (`npx supabase db push --linked`), then set the contact in admin Settings.
- PR #78 adds `20251225090000`; whichever merges second makes the migration count 57.
