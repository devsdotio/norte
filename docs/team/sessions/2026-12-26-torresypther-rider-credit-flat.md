---
date: 2026-12-26
dev: torresypther
agent: claude-code
branch: xyp/rider-credit-flat
features: [F6.3, F6.4]
---

# Rider credit screen: flat, tabs, details sheet

## Goal
Bring the admin's UI patterns to the rider Commission credit screen, drawn flat.

## Done
- `apps/mobile/app/(rider)/credit.tsx`: Add credit / Top-ups / History tabs with a count of open top-ups; rows open details; GCash payment progress shows above the tabs; a loading state (it used to say "No top-ups yet" while loading).
- `apps/mobile/src/features/rider/CreditSheets.tsx`: top-up and credit-change details. Continue to GCash and Cancel payment moved from the row into the sheet.
- Kit: `Flat`, `Sheet`, `Toast` (new); `ListRow` takes `below` and `accessibilityLabel`. AppHeader, Card, KitButton, TextField, Segmented and Feedback read `useFlat()`.
- `credit-catalog.ts`: icons, plain-word explanations, `openTopupCount` (with a test).

## Decisions
- ADR-064 (proposed): this screen is flat; the rest of the app keeps soft 3D.
- After Cancel payment the app reads the top-up again and says "cancelled" only if it is: the server leaves a payment that was just paid as it is, without an error.

## Not done / loose ends
- Pushed 2026-12-26 (code in `a4888ea`); PR to `staging` not opened yet.
- `pnpm check:tests` fails on `apps/web-admin/src/lib/friendly-error.test.ts` (12 to 10 assertions), from earlier merged work, not this branch.
- Not tried on a phone, and not against hosted Supabase.
- ReceiptSheet, BarangayPicker and PinPickerModal still have their own modals; they could move to `Sheet`.

## Verification
- Mobile typecheck clean, 522 tests pass, lint 0 errors, Android bundle builds.
- Browser at 360 px with the prototype backend: send a reference, open details, start and cancel a GCash payment, credit added, history.

## For Rendyll
- Confirm ADR-064. ADR-062 is used on `xyp/admin-dialogs-sheets` (not merged yet), so the next free number is 065.
- No migration, env var or RPC change.
