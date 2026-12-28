# Architecture

## Monorepo layout

```
apps/
  mobile/        # Expo RN — one app "Norte"; customer and rider sides (ADR-043)
  web-admin/     # Next.js App Router — admin + merchant ops
packages/
  shared/        # Domain types, Zod, brand tokens, maps/payment interfaces
  typescript-config/
```

**Package manager:** pnpm · **Orchestration:** Turborepo

## Client stack (mobile)

Status as of 2026-12-01 — **installed** means it is in `apps/mobile/package.json` today;
**target** means planned (also listed in the concept PDF) but not added yet. Add a target library
in the PR of the feature that first needs it, not speculatively.

| Concern | Library | Status |
|---------|---------|--------|
| Framework | React Native 0.88 (New Architecture) + **Expo SDK 58** + TypeScript | installed |
| Navigation / deep links | **Expo Router** (typed routes) | installed |
| Backend client | `@supabase/supabase-js` + AsyncStorage session | installed |
| Location | `expo-location` — foreground only, ~60 s while online (`PHASE1_LOCKED.md`) | installed |
| Camera / KYC capture | `expo-image-picker` (camera only for KYC), `expo-file-system` | installed |
| Validation | Zod (via `@norte/shared`) | installed (shared) |
| Background GPS | `expo-task-manager` + Android foreground service | target — F5.3 |
| Maps | MapLibre GL JS + OpenFreeMap tiles in `react-native-webview` (works in Expo Go) | installed — ADR-025, PR 18; live tracking map F5.3 |
| Styling | NativeWind | target — today: StyleSheet + `src/components/ui.tsx` |
| Animation / gestures / lists | Reanimated, Gesture Handler, FlashList | target — map bottom sheets, long lists |
| State | Zustand (client) + TanStack Query (server cache) | target — today: React state + `src/lib/*` hooks |
| Forms | React Hook Form + Zod resolver | target |
| Offline queue | MMKV / Expo SQLite | target — F5.4 |
| Push | `expo-notifications` + FCM | target — dispatch alerts |
| Monitoring | Sentry | target |

**Production builds:** EAS Build/Submit/Update — not Expo Go for GPS/maps. No `eas.json` committed yet.

## Web admin

- Next.js 15 (App Router) + TypeScript + Tailwind 3 + `lucide-react`, `clsx`/`tailwind-merge` — installed
- shadcn/ui — target (today: hand-rolled components in `src/components/ui`)
- Same Supabase client patterns (`@supabase/ssr`); service role only in server code; uses `@norte/shared` types

## Backend

- **Supabase:** Postgres + PostGIS, Auth, Realtime, Storage, Edge Functions
- PostGIS **rider discovery**: `ST_DWithin`, tier, cargo, service toggles, **`available_float ≥ estimate`** for `rider_fronts_cod` (F5.2)
- **Errand state machine** (`ErrandStatus` in `@norte/shared`, transitions in `errand-transitions.ts`): draft → awaiting_rider → awaiting_confirm → confirmed → purchasing | picking_up → in_transit → delivered; cancelled / disputed as exits
- **Float reservation** on confirm; release on terminal states (`docs/PAYMENTS.md`)
- **RLS** on every user-facing table; admin uses elevated roles via service layer in web-admin only
- Edge Functions: rider eligibility, float reserve/release, PayMongo webhooks, sensitive workflows

## Integrations

| Concern | Choice | Notes |
|---------|--------|-------|
| SMS OTP | Semaphore or Twilio | TBD in `OPEN_QUESTIONS.md` |
| Push | Expo push via `expo-notifications` (ADR-032, F5.6, not built) | |
| Payments | **PayMongo** (ADR-066) | Webhooks → ledger in Postgres |
| Maps/routing | **OpenFreeMap** tiles (no key); distance = PostGIS straight line × zone road factor in `quote_delivery`; planned: Google maps in the same web view + Google Routes road distance at Continue, OpenFreeMap as fallback (ADR-035/036); self-hosted OSRM optional | `MapsProvider` in shared package |
| Monitoring | Sentry | Mobile + web |

## Geographic rollout

- `service_zones` table (or equivalent): polygon + metadata per municipality
- MVP: **Bogo City** zone enabled; 4th district = additional rows, not forked apps
- Fare config per zone where LGU caps differ

## Data layer

- Canonical schema, indexes, RLS, money types, and archival rules: **`docs/DATABASE.md`**
- Traffic tiers, Realtime, caching, and break-glass scale path: **`docs/SCALABILITY.md`**

Migrations implement table groups defined in `DATABASE.md`; new hot-path queries need indexes (or a PR note explaining deferral).

## Scalability notes (district-scale)

Quick reference — detail in **`docs/SCALABILITY.md`**.

| Risk | Mitigation |
|------|------------|
| Realtime connection limits | Narrow subscriptions; throttle location; polling fallback (`F5.4`) |
| Dispatch double-accept | Transactional job assignment (`UPDATE ... WHERE status = 'pending'`) |
| PostGIS hot paths | GIST + partial `online` indexes; `statement_timeout` on match RPC |
| DB growth | Append-only events; partition/archive per `DATABASE.md` |
| KYC storage growth | Storage buckets + lifecycle; compress client-side |
| Weak networks | Offline outbox pattern; SMS for critical state only |
| Connection exhaustion | Supavisor pooler; short transactions; no HTTP inside DB txn |

## Environments

| Env | Purpose |
|-----|---------|
| `local` | Supabase local / dev project |
| `staging` | Full integration, PayMongo test mode |
| `production` | Bogo pilot |

Use separate Supabase projects per env. No production keys in mobile beyond anon key.