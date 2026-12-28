---
date: 2026-12-28
dev: Rendyll
agent: claude-code
branch: feat/F2.7-store-directory
features: [F2.7]
---

# Live store directory for Pabili (F2.7)

## Goal
Live builds showed no stores: the store list and store page were prototype-only sample data. Build the ADR-037
directory: ops-listed stores, the customer's recent stores, customer-added stores pending ops review, and the store
linked to the errand. The developer decided: no Google Places search in this PR (follow-up, needs the Maps key), and
Home lists listed stores with no menus, prices or ratings. PR #151 → `staging`.

## Done
- **Shared** (`packages/shared/src/domain/stores.ts` + test):
  - Statuses (listed / pending / hidden), sources (ops / customer / google), categories food / grocery / pharmacy /
    palengke / other with labels.
  - `STORE_RULES`: name 2–80, note ≤ 200, hours ≤ 80, 5 customer adds a day, 150 m pin match, 5 recents.
  - Helpers: `checkStoreInput`, `pinMatchesStore`, `rankStores` (accent and case folding; recents first),
    `errandCategoryForStore` (palengke → other).
  - The test reads the migration so the SQL limits can't drift.
- **Migration `20260115090000_stores.sql`**:
  - `stores` table. RLS: listed for everyone signed in, pending only for the customer who added it.
  - Column grant: clients read every column but `created_by` / `reviewed_by` / `reviewed_at`.
  - `errands.store_id` (nullable, partial index).
  - RPCs, client:
    - `customer_add_store(p_name, p_category, p_lng, p_lat, p_note)`: pending; inside an enabled zone; 5 a day under a per-customer advisory lock; a retry (same name within 150 m, pending or listed) returns the same row; refuses suspended customers.
    - `customer_recent_stores()`: security invoker, named columns, RLS does the visibility.
    - `customer_set_errand_store(p_errand_id, p_store_id)`: own Pabili in draft or awaiting_rider with no rider; store visible to the caller; same zone; quoted store pin within 150 m; retry-safe.
  - RPCs, service role (`assert_admin_actor`):
    - `admin_save_store(p_admin_id, p_store_id, p_name, p_category, p_lng, p_lat, p_note, p_hours)`: add (listed) or edit; the zone comes from the pin.
    - `admin_review_store(p_admin_id, p_store_id, p_action, p_merge_into)`: list / hide / merge. A merge needs a listed target in the same zone, moves `errands.store_id`, and locks both rows in id order.
  - Trigger `profiles_hide_deleted_customer_stores` → `stores_hide_deleted_customer()` (internal): account deletion hides pending stores and clears their note.
- **SQL tests:** `supabase/tests/stores.test.sql` (54); 6 rows in `permission_matrix.test.sql`.
- **App** (`apps/mobile`):
  - `src/lib/stores.ts` (+ test, 12), with a prototype version in `src/prototype/backend.ts` (sample stores in the live shape).
  - `src/features/stores/`:
    - `categories.ts`: icons and tones;
    - `use-store-directory.ts`;
    - `StorePicker.tsx`: search, recents, "Not on the list?";
    - `StoreCard` and `StoreBanner` now take a `DirectoryStore`.
  - `order/OrderSteps.tsx` store step shows the picker, with a hand-pinned fallback and "Pick from the store list".
  - `request.tsx`:
    - picking a store sets the pin, name and category;
    - `?storeId=` from Home picks the store;
    - after `createPabiliErrand`, `linkStore` runs before `sendToPinned`: a hand-named store is added with `addStore` first, then linked with `setErrandStore`, retried once; it never blocks the order.
  - Home (`(tabs)/index.tsx`) lists listed stores by category, with loading, error and empty states.
  - `store/[id].tsx`: name, kind, landmark, hours, map, "Order from here".
  - Removed: `features/stores/data.ts`, `data.test.ts`, `PickCard.tsx`, `pabili-list.tsx` (the priced shopping list) and `PabiliListProvider`.
- **Admin** (`apps/web-admin`):
  - `lib/admin/stores.ts`: `fetchAdminStores`, `saveStore`, `reviewStore`.
  - `lib/admin/store-form.ts` (+ test): lat/lng parsing, paste "lat, lng", Google Maps link.
  - `app/(admin)/stores/` page and actions.
  - `components/stores/store-form-control.tsx` and `store-review-control.tsx`.
  - Nav entry "Stores" (Setup) and a route skeleton.
  - `friendly-error.ts` maps 'store not found'.
- **Docs:** PHASE1_STATUS and FEATURES (F2.7 🔧 / `[~]`), DATABASE (head and implementation row), PHASE1_LOCKED (store limits), AGENTS head (85 files), TEST_CHANGES (removed sample-store test; appended admin test), WORKBOARD.

## Decisions
- The store is linked with a separate `customer_set_errand_store` call right after `create_errand_v2`, which stays unchanged (same pattern as item photos), instead of a new parameter.
- A store pinned and named by hand is added as a pending store when the order is placed, so it shows in that customer's recents and in the ops queue. The errand's own category becomes the store's category.
- The client can't read `created_by`, so a listed customer store doesn't name its customer.
- Accepted from the RLS review:
  - a merge bumps `updated_at` on the errands it moves (merges are rare);
  - ops can move a linked store's pin or zone;
  - no GIST index on `stores.location` until there's server-side "near me" search.
- No new ADR: ADR-037 covers it.

## Not done / loose ends
- **Migration not on hosted.** After #151 merges: `npx supabase db push --linked`. No Edge Function changed.
- Google Places search ("Search Google Maps" button, `place-search` function, limits): follow-up once the Maps key and billing exist. `source = 'google'` and `google_place_id` are ready, but nothing writes them.
- Not tried on a phone.
- The rider app shows the store through `pickup_hint` and the pin as before. It never reads `stores`, which is right for pending stores the rider can't see.
- Ops should check a customer store's landmark before listing it: once listed, everyone sees it.

## Verification
- `pnpm verify`: passed (shared 775, mobile 596, admin 210 tests; lint, check-tests, test:scripts, fare cases, functions, both builds).
- `node scripts/test-db-hosted.mjs --with-migration supabase/migrations/20260115090000_stores.sql`: all 55 SQL files ok on hosted (rolled back), including stores 54/54, permission_matrix 11/11 and account_deletion 41/41.
- The `rls-reviewer` subagent found no blocking bugs; its fixes are applied (see Done).

## For torresypther
- **Pabili form changed:**
  - `request.tsx`, `CustomerHomeView` (`stepper.store`) and `OrderSteps` `StoreStep` (new optional `store` prop).
  - The `PabiliListProvider` / `usePabiliList` shopping list is gone.
  - Rebase any Request-screen work on `xyp-frontend` onto this.
- Home and `store/[id]` now read live stores. `features/stores/data.ts` no longer exists.
- Admin has a new **Stores** page under Setup. A new nav item might affect admin layout work.
- Apply migration `20260115090000_stores.sql` (after merge). It adds a trigger on `profiles` (`after update of deleted_at`); a later redefinition of account deletion keeps it working as long as it still sets `deleted_at`.
