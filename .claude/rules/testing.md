---
paths:
  - "**/*.test.{ts,tsx,mjs}"
  - "supabase/tests/**/*.sql"
  - "scripts/e2e/**/*"
  - "apps/web-admin/e2e/**/*"
  - "apps/mobile/.maestro/**/*"
  - "docs/team/TEST_CHANGES.md"
---

# Testing

Canonical: `docs/TESTING.md`. CI is by hand (ADR-047): `pnpm verify` before every PR.

- Never loosen, skip or delete a test to get green. Edit one only when its behaviour was deliberately
  changed, and log it in `docs/team/TEST_CHANGES.md` (`scripts/check-tests.mjs` counts titles and assertions).
- Where a test goes:
  - shared domain rule → Vitest beside it; money/fare math also `*.property.test.ts`
  - RPC, RLS, grant → pgTAP in `supabase/tests` (SQL rules in `database.md`)
  - two callers at once → `scripts/e2e/races.mjs`
  - Edge Function → `supabase/functions/*/*.test.ts` (`pnpm test:functions`)
  - mobile `src/lib` helper → Vitest beside it; admin flow → Playwright in `apps/web-admin/e2e`
- One test that fails when the risky branch breaks (zero, last item, rounding, expired window,
  second caller), not coverage.
