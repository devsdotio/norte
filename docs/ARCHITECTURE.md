# Architecture

## Monorepo layout

```
apps/
  mobile/        # Expo RN — customer + driver flavors (single codebase)
  web-admin/     # Next.js App Router — admin + merchant ops
packages/
  shared/        # Domain types, Zod, brand tokens, maps/payment interfaces
  typescript-config/
```

**Package manager:** pnpm · **Orchestration:** Turborepo

## Client stack (mobile)

- React Native (New Architecture) + **Expo** + TypeScript
- **Expo Router** — navigation & deep links (trip share URLs)
- NativeWind, Reanimated, Gesture Handler, FlashList
- Zustand + TanStack Query + React Hook Form + Zod
- MMKV / Expo SQLite — offline queue (F5.4)
- `expo-location` + `expo-task-manager` — foreground/background GPS
- Maps: **provider-agnostic** via `@sugo/shared` (implementation TBD)

**Production builds:** EAS Build/Submit/Update — not Expo Go for GPS/maps.

## Web admin

- Next.js (App Router) + TypeScript + Tailwind + shadcn/ui (when scaffolded)
- Same Supabase client patterns; uses `@sugo/shared` types

## Backend

- **Supabase:** Postgres + PostGIS, Auth, Realtime, Storage, Edge Functions
- PostGIS **rider discovery**: `ST_DWithin`, tier, cargo, service toggles, **`available_float ≥ estimate`** for `rider_fronts_cod` (F5.2)
- **Errand state machine**: request → rider_selected → confirmed → purchasing | picking_up → in_transit → delivered | cancelled
- **Float reservation** on confirm; release on terminal states (`docs/PAYMENTS.md`)
- **RLS** on every user-facing table; admin uses elevated roles via service layer in web-admin only
- Edge Functions: rider eligibility, float reserve/release, Xendit webhooks, sensitive workflows

## Integrations

| Concern | Choice | Notes |
|---------|--------|-------|
| SMS OTP | Semaphore or Twilio | TBD in `OPEN_QUESTIONS.md` |
| Push | FCM via `expo-notifications` | |
| Payments | **Xendit** | Webhooks → ledger in Postgres |
| Maps/routing | **TBD** | Interface in shared package |
| Monitoring | Sentry | Mobile + web |

## Geographic rollout

- `service_zones` table (or equivalent): polygon + metadata per municipality
- MVP: **Bogo City** zone enabled; 4th district = additional rows, not forked apps
- Fare config per zone where LGU caps differ

## Scalability notes (district-scale)

| Risk | Mitigation |
|------|------------|
| Realtime connection limits | Batch driver location updates; consider throttling + Redis later if outgrowing Supabase Realtime |
| Dispatch double-accept | Transactional job assignment (`UPDATE ... WHERE status = 'pending'`) |
| PostGIS hot paths | Indexes on geography + partial indexes on `online` drivers; match in Edge Function with statement timeout |
| KYC storage growth | Lifecycle policy; compress images client-side |
| Weak networks | Offline outbox pattern; SMS for critical state only |

## Environments

| Env | Purpose |
|-----|---------|
| `local` | Supabase local / dev project |
| `staging` | Full integration, test Xendit sandbox |
| `production` | Bogo pilot |

Use separate Supabase projects per env. No production keys in mobile beyond anon key.