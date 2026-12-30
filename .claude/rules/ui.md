---
paths:
  - "apps/mobile/app/**/*.tsx"
  - "apps/mobile/src/{components,features}/**/*.tsx"
  - "apps/web-admin/src/app/**/*.tsx"
  - "apps/web-admin/src/components/**/*.tsx"
  - "packages/shared/src/brand/**/*"
---

# UI (app and admin)

Canonical: `docs/PRODUCT.md` → Brand, `packages/shared/src/brand/tokens.ts`.

- Colors, fonts, spacing from the tokens; reuse the kit (`apps/mobile/src/components/kit`,
  `apps/web-admin/src/components/ui`) and match how sibling screens do it.
- App spacing (`space`): 4–8 inside a pair (icon and text, title and hint), 12 between related items and stacked cards,
  16–20 between groups inside a card, 24 between sections (`AppScreen` does it). A row of chips or buttons: 8 or more.
- Screens call `src/lib/*`, never Supabase. On failure show the friendly error, never success.
- Money actions (accept, receipt, top-up, cancel) disable while in flight: a double tap on slow data must not send twice.
- Loading, empty and error states on every async screen.
- One app, two sides (ADR-043): side-specific screens under `(customer)` / `(rider)`.
  Real behaviour goes in `src/lib`, never only in `src/prototype`.
