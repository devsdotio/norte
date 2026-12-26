---
date: 2026-12-26
dev: torresypther
agent: claude-code
branch: xyp/flat-mobile
features: [UI]
---

# Flat look on the customer and rider screens

## Goal
Give every customer and rider screen the flat look the rider credit screen got.

## Done
- Kit and feature screens: bevels, sheens, shadows and press tilt removed. White surfaces use the new `edge` token in `apps/mobile/src/components/kit/theme.ts`, or their own border.
- `<Flat>` / `useFlat()` (`flat.tsx`) deleted: flat is now how the kit draws. `usePressDepth` only sinks; it no longer needs `onLayout`.
- Text boxes, the date field and the chat box have a darker edge. The light `OtpField` (rider handoff code) is flat.
- Icon tiles now show their soft coral fill; the old sheen was opaque and hid it.

## Decisions
- ADR-065 (proposed): mobile is flat; only sign-in keeps `depth` and `sheen`.

## Not done / loose ends
- Pushed 2026-12-26; PR to `staging` not opened yet, and it comes after the one for `xyp/rider-credit-flat`.
- Not tried on a phone, and not against hosted Supabase.
- Sign-in screens still have the soft look.
- Uncommitted edits by someone else were in this folder: admin finance (`apps/web-admin`), and, after the push, 24 files in `apps/mobile` (some sign-in, customer and rider screens). They are not part of this work, not reviewed or tested here, and not on the pushed branch.
- PR titles and descriptions for both branches are written; torresypther opens them.
- Admin dev server error `__webpack_modules__[moduleId] is not a function`: a `next build` ran at 23:40 while `next dev` (port 3001) was using the same `apps/web-admin/.next`. Not a code fault (admin types clean, 197 tests pass). Fix: stop dev, delete `.next`, start dev. Done 2026-12-26; login loads again, pages behind it not checked.
- Rider registration stepper splits "Documents" at 360 px in the browser; the stepper's sizes were not changed here.

## Verification
- Mobile typecheck, tests, lint and Android bundle.
- Browser at 360 px with the prototype backend: customer tabs, home, store, order form, vouchers, suki, rider picking; rider tabs, going online, accepting a job, credit, registration; sign-in unchanged. Chat threads, handoff code and dialogs not looked at.

## For Rendyll
- Confirm ADR-065 (with ADR-064). Next free number is 066.
- No migration, env var or RPC change.
