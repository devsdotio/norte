---
paths:
  - "supabase/functions/**/*.ts"
  - "apps/web-admin/src/app/api/**/*.ts"
  - "apps/web-admin/src/app/**/actions.ts"
  - "apps/web-admin/src/app/**/*-actions.ts"
  - "apps/web-admin/src/lib/admin/**/*.ts"
  - "apps/mobile/src/lib/**/*.ts"
---

# API callers (TypeScript side)

The API is Postgres RPCs; SQL rules are in `database.md`. This covers the code that calls them.

- Mobile: one module per area in `apps/mobile/src/lib`. It calls `supabase.rpc(...)`, maps rows to
  camelCase types, passes errors through `friendlyError`, and has a `PROTOTYPE_MODE` branch to
  `@/prototype/backend`. Screens never import Supabase.
- Money crosses every boundary as integer centavos (`…Centavos`).
- Admin `"use server"` actions return `{ error?: string }`, never throw (production hides the message),
  and call a `lib/admin/*` function that runs `assertAdmin()` first. `app/api/` routes check
  `getAdminSession()` before the service-role client.
- Edge Functions: logic in a testable module (`push.ts`, `sms.ts`); `index.ts` only wires `Deno.env`
  and `fetch`. A retry with the same input must not send or write twice.
