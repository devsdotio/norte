# One Norte app, role-based screens — design

**Date:** 2026-12-11 · **Dev:** Rendyll (Dev A) · **Feature ID:** F1.13 (new) · **ADR:** ADR-043 (new, supersedes ADR-002) · package id shortened to `com.norte` on 2026-12-12 (developer; the approved design had an extra `.app` suffix)
**Status:** design for review · nothing built · build after F5.6 part 2 push is seen working on a phone

## Why

Today `apps/mobile` ships as two installs, "Norte" (`com.norte.customer`) and "Norte Rider" (`com.norte.rider`), chosen
at build time by `EXPO_PUBLIC_APP_FLAVOR` (ADR-002). The developer wants **one app called "Norte"** where the signed-in
account decides which screens it sees, because it is simpler and cheaper to run:

- every change is built, installed and tested once, not twice (two EAS projects, two Firebase Android apps, two FCM
  keys, two build profiles each for development and preview, two nightly APKs today);
- pilot distribution is one APK link and one install, so no one installs the wrong app;
- it matches the data model already in place: one phone number is one account, and a rider's account can already order
  (see "How it works today").

Store fees are not a reason: Play and Apple charge per developer account, not per app.

## Goals

- One installable app: name **Norte**, Android package / iOS bundle id **`com.norte`**, scheme `norte`, one EAS
  project, one Firebase Android app, one FCM key.
- After sign-in the app opens on the **rider side** for anyone who has started rider registration, otherwise the
  **customer side** (decision A, below).
- A person who has both can switch sides from Account; the phone remembers the last side used per account.
- A customer can start rider registration from Account ("Become a rider").
- Push, app lock and the sign-in steps follow the account and the side, not the build.
- The role-switch edge cases are covered by named tests (see "Tests").

## Non-goals

- No server-side role change. `profiles.role` stays as it is (riders keep `'customer'`); no "active side" column. The
  server already authorises by who the caller is (RLS + `SECURITY DEFINER` RPCs, ADR-016/018), never by which app
  called.
- No new screens for ordering or riding beyond the side switch and the "Become a rider" entry. Existing `(customer)`
  and `(rider)` screens move as they are.
- No background location, no merchant side, no web-admin change.
- No store submission in this feature.

## Anti-goals (failure even if it works)

- A rider who opens the app to work has to tap through a chooser every launch.
- Any client-side value (the remembered side, a route) becomes something the server trusts.
- A rider loses app lock because they are on the customer side, or a rider pending KYC can't order while they wait.
- A push for one side is silently dropped because the phone is on the other side.

## How it works today (what this changes)

**Flavor plumbing**

- `apps/mobile/app.config.ts` — `byFlavor` holds name, slug (`norte-customer` / `norte-rider`), scheme, bundle ids,
  `easProjectId` (`0b9ee4f3…` / `bc713ea5…`) and the location permission text per flavor; `extra.appFlavor` carries the
  flavor into the app.
- `apps/mobile/src/lib/flavor.ts` — `getAppFlavor()`, `isRiderFlavor()`. Callers (12 files):
  `src/components/auth-shell.tsx` (`authStepsFor`), `src/components/PushBridge.tsx`,
  `src/features/shared/AppLockSettings.tsx`, `src/lib/auth-context.tsx` (`profileUserId`: only the customer flavor
  loads name/consent), `src/lib/customer-place-context.tsx`, `src/lib/entry-route.ts` (type), `src/lib/launch-ready.ts`,
  `src/lib/rider-entry.tsx` (only the rider flavor resolves the rider step), `app/(auth)/phone.tsx`, `verify.tsx`,
  `name.tsx` and `location.tsx` (redirect riders to `/(rider)/gate`).
- `apps/mobile/package.json` — `dev:customer`, `dev:rider`, `live:customer`, `live:rider`.
- `apps/mobile/eas.json` — `development-customer`, `development-rider`, `preview-customer`, `preview-rider`.
- `apps/mobile/.maestro/` — customer flows use `appId: com.norte.customer`, rider flows `com.norte.rider`.
  `padeliver.yaml` drives both apps on one emulator (it calls `subflows/rider-accept.yaml`); Pabili is two separate
  flows, `customer-pabili.yaml` then `rider-job.yaml`.
- `.github/workflows/nightly-e2e.yml` — one prebuild + `assembleRelease` per flavor (`norte-customer.apk`,
  `norte-rider.apk`).
- `apps/mobile/google-services.json` — Firebase project `norte-16aef`, Android apps for both packages.

**Routing.** `app/index.tsx` (also at `/entry`, which a side switch uses because `/` is the customer Home tab from inside the customer screens) redirects to `entryRoute()` (`src/lib/entry-route.ts`), fed by `useEntryRoute()`
(`src/lib/launch-ready.ts`). The flavor picks the branch: rider → app lock (`riderNeedsLock`) → rider step
(`RIDER_STEP_HREFS`) or `/(rider)/gate`; customer → Name (name + consent) → Location → `/(customer)/(tabs)`.

**Who is a rider.** Not `profiles.role`: no migration ever sets `'driver'`, and the role is ops-only
(`profiles_prevent_self_role_change`, `set_profile_role`). A rider is an account with a `rider_profiles` row, created by
`rider_register(tier)` (`kyc_status` `draft` → … → `approved`, also `resubmit` / `rejected` / suspended per F1.8).
`resolveRiderStep()` → `nextRiderStep(null)` returns `"tier"`, so today "no rider row" and "start registration" are the
same thing; in one app they must differ.

**One phone number = one account.** Sign-in is phone OTP, so the same person signing into both apps today is the same
account. The server only stops them picking themself as rider (`cannot select self as rider`).

**Push (F5.6, on in hosted 2026-12-11).** Tokens belong to an account (`push_tokens.profile_id`); `register_push_token`
moves a token to whoever signed in last on that phone; sign-out unregisters (`auth-context.tsx`). Only the app side
filters by flavor: `pushRoute(data, flavor)` and `showPushInForeground(data, flavor)` in
`packages/shared/src/domain/push.ts` return null/false for the other flavor's kinds. Channels `jobs` and `updates`
(`src/lib/push.ts`) are created in both builds.

**App lock (F1.12, ADR-042).** `appLockRequired(flavor)` (`packages/shared/src/domain/app-lock.ts`) is true for the
rider flavor; customers are offered it once and can turn it off in Account (`AppLockSettings.tsx`).

## Approaches considered

1. **Runtime side, same route groups (chosen).** Keep `(auth)`, `(customer)`, `(rider)`. Replace the build flavor with
   a *side* (`"customer" | "rider"`) worked out in the app from the account's rider status (already loaded) and a
   remembered last side per account on the phone. Most of the change is in `entryRoute`, which already decides where a
   person lands. No migration. Trade-off: the entry rule now covers both trees and switching.
2. **Server-side role.** Set `profiles.role = 'driver'` at `rider_register` and add an "active side" column. Needs a
   migration and changes to the role-protection trigger for state the server never uses; riders are customers too,
   so a single role doesn't fit. Rejected.
3. **Keep two builds under one name.** Two builds with the same package id replace each other, so this is still two
   installs in practice. Rejected.

## Decisions (developer, 2026-12-11)

- **One app** for Phase 1 (simpler and cheaper; splitting later stays possible).
- **Decision A — rider side wins, with a switch.** Anyone with a rider row opens on the rider side; Account offers
  "Switch to ordering" / "Switch to riding"; the phone remembers the last side; a rider pending KYC lands on review but
  can switch to order; customers get "Become a rider".
- **An unfinished rider sign-up counts as a rider.** Any `rider_profiles` row, including `draft`, means the rider
  side is the default (until they switch and the phone remembers) and the app lock is required and can't be turned
  off. No "cancel rider sign-up" in this feature (it would need a new RPC).
- **Package id `com.norte`** (new; nothing is in a store yet, so this is the cheapest it will ever be). Every test
  phone reinstalls once.

## Design

### 1. The side (shared domain, tested)

New `packages/shared/src/domain/app-side.ts`:

```ts
export type AppSide = "customer" | "rider";
/** null = no rider row. */
export type RiderStanding = null | { kycStatus: KycStatus };
export function defaultSide(standing: RiderStanding): AppSide;            // rider row → "rider", else "customer"
export function resolveSide(standing: RiderStanding, remembered: AppSide | null): AppSide;
//  no rider row → always "customer" (a remembered "rider" from an old account on this phone is ignored)
//  rider row → remembered ?? "rider"
export function canSwitchSide(standing: RiderStanding): boolean;          // true iff a rider row exists
export function appLockRequiredFor(standing: RiderStanding): boolean;     // rider row → true, regardless of side
```

`appLockRequired(flavor)` is replaced by `appLockRequiredFor(standing)` (test change logged in
`docs/team/TEST_CHANGES.md`). A rejected or suspended rider still has a rider row: the side stays available (the gate
screen explains their status) and the lock stays required. *Builder's call, flagged:* whether a **rejected** rider
should default to the customer side instead — default here is no (same as today's rider app).

### 2. Remembered side (phone)

`src/lib/side-memory.ts`: last side per account id in AsyncStorage (`norte.side.<userId>`), not SecureStore (not a
secret). Written on every switch; read once per sign-in. Never sent to the server. Sign-out leaves it (the next sign-in
of the same account reopens the same side); another account signing in on the phone reads its own key.

### 3. Side context and entry rule

- `src/lib/side-context.tsx` — `SideProvider` exposes `{ side, standing, switchTo(side) }`. `standing` comes from the
  rider step resolution, which now runs for **every** signed-in account (`rider-entry.tsx` drops its flavor check and
  returns `kind: "none"` when there is no rider row instead of `"tier"`).
- `src/lib/flavor.ts` is deleted; every caller reads `useSide()` (or receives `side` as a parameter in pure code).
- `entryRoute` takes `side` and `rider: RiderEntry` with a new `{ kind: "none" }`:
  - signed out → `/(auth)/phone`;
  - waits while the rider standing or the remembered side is loading (the splash holds, as now);
  - rider standing **couldn't be read** (`kind: "unknown"`, a failed read, not "no row"): if this account has a
    remembered side, use it (the rider gate re-reads and explains, as today); with nothing remembered, show the
    existing retry screen (`ProfileRetry` pattern), never the rider gate. *My call:* a plain customer on a bad
    connection must not land on rider screens, and a rider must not slip past the required lock.
  - rider row and no lock → `/(auth)/set-pin?mode=required` (whichever side);
  - side `rider` → rider step / `/(rider)/gate` (as today);
  - side `customer` → Name (name + consent) → Location → `/(customer)/(tabs)` (as today). A rider switching to ordering
    for the first time therefore sees the Name step once (privacy consent is the customer's, F1.2).
- `auth-context.tsx` loads the customer profile for every signed-in account (needed the moment someone switches);
  `customer-place-context.tsx` likewise, but only reads when the side is `customer`.
- `(auth)/phone`, `verify`: one set of copy; steps come from `authStepsFor(side)` once the side is known, `["Phone",
  "Code"]` before. `name`, `location`: the "riders go to the gate" redirects become "side is rider → entry".

### 4. Switching sides

- **Account (customer side):** "Become a rider" → if no lock, set PIN first (required) → `/(rider)/onboarding/tier`
  (calls `rider_register` as today) → side becomes `rider`. Until the row exists, a short-lived "rider start" flag
  (this sign-in only) is the one case where a rider-less account may reach `/(rider)/onboarding/tier`. For someone who already has a rider row this row reads
  "Switch to riding".
- **Account (rider side):** "Switch to ordering". If the rider is **online**, switching asks to go offline and does so
  through the existing go-offline RPC (no rider looks available while not on the rider side; location stops). If the
  rider has an **active job**, switching is blocked with a message (finish or hand back the job first). *Builder's
  call, flagged:* blocking on an active job vs. allowing it with a warning — default here is block.
- **Customer with an active errand switching to riding:** allowed; the errand continues and its pushes still arrive.
- A switch is a `router.replace` to the side's entry, so Back never crosses sides. Every switch, from Account or from
  a push, sets the side and then goes through `entryRoute`, so Name / set-PIN still run when needed.
- **Signing out while online** takes the rider offline first (same go-offline RPC, `rider_set_online`), before the
  push token is unregistered. *My call:* sign-out removes the phone's push token, so an online rider who signed out
  could be picked and never hear about it.

### 5. Push

- `pushRoute(data, side)` and `showPushInForeground(data, side)` take the current side instead of the flavor:
  - tap on a push for the **other** side → switch to that side (only if `canSwitchSide`; a customer-side push always
    applies to every account), then open its route. A rider-kind push on an account with no rider row is ignored.
  - foreground banner: shown for every kind except `job_picked` while on the rider side (the in-app alert covers it,
    as now). On the customer side a `job_picked` banner **is** shown, so the rider sees it.
- A tap that needs a side switch uses the same switch path as Account: if the rider is online it asks to go offline
  first; if the rider has an active job the switch is refused with the same message and the tap does nothing more.
  After the switch, `entryRoute` runs; the push's route is kept pending (PushBridge already holds a tap until the
  person is past `(auth)`) and opens once they reach their screen. *My call.*
- Signature changes: the second parameter becomes `AppSide` (same two values as `PushAudience`), plus a new
  `pushTarget(data): { side, route } | null` used by `PushBridge` so the switch-then-route logic is tested in shared.
- No server change. Tokens already belong to the account; a token from the old `@rrndxx/norte-customer` /
  `@rrndxx/norte-rider` builds stops working when the old app is uninstalled and is removed by `push_finish` on the
  next `DeviceNotRegistered`.
- `send-push` and the `jobs` / `updates` channels are unchanged.

### 6. App lock

Required for any account with a rider row (`appLockRequiredFor`), on either side; `AppLockSettings` hides "Turn off"
for them. A customer who starts "Become a rider" sets a PIN before the tier step. Lock records are kept per account on
the phone and are cleared on sign-out and on every fresh SMS sign-in (`app-lock-context.tsx:93-106`,
`auth-context.tsx`); that stays as it is, so after any account change a rider meets set-PIN again (E2E must handle
this, section 9).

### 7. Identity and build

- `app.config.ts`: no `byFlavor`. `name: "Norte"`, `slug: "norte"`, `scheme: "norte"`, `com.norte` (iOS + Android),
  one `easProjectId`, `extra.appFlavor` removed. Location permission text merges both: used to fill in your barangay
  and find riders near you, and, while you are online as a rider, to let customers pick you; read only while the app
  is open.
- **New EAS project** `@rrndxx/norte` (`eas init` with the new slug); upload the FCM V1 key to it
  (`eas credentials`). The old projects `@rrndxx/norte-customer` and `@rrndxx/norte-rider` are left as they are (not
  deleted) until the new app is seen receiving push on a phone; then archived by the developer.
- **Firebase** `norte-16aef`: add Android app `com.norte`, download a new `google-services.json` (it may keep the
  two old clients; harmless). Developer step.
- `eas.json`: `development`, `preview` (no flavor env). `package.json`: `dev`, `live` (drop the four flavor scripts).
- Icon and splash: the existing Norte assets (no change).
- Installed dev builds (rider build `326a9d3c` and any customer build) are uninstalled; one new development build.

### 8. Prototype mode

`app/prototype/*` already offers both demos from one index; `EXPO_PUBLIC_PROTOTYPE=1` keeps working with `pnpm dev`.
The fake auth path picks the side with the same `resolveSide` (prototype rider = has a rider row).

### 9. E2E (Maestro + nightly)

- One APK (`norte.apk`), `appId: com.norte` in every flow.
- `padeliver.yaml` and the Pabili pair now sign the customer out and the rider in on the same app (or the reverse)
  between phases: new subflow `subflows/switch-account.yaml` (sign out → phone → code → set-PIN for the rider, since
  lock records are cleared on sign-in; test numbers as today). Because sign-out takes a rider offline, the rider goes
  online after signing in, not before the customer phase.
- New flow `side-switch.yaml`: a rider account opens on the rider side, switches to ordering, sees Name once, places
  nothing, switches back.

## Edge cases and their tests

Shared (Vitest, `packages/shared/src/domain/app-side.test.ts`, `push.test.ts`):

| Case | Test |
|------|------|
| No rider row → customer, even if "rider" was remembered on this phone | `resolveSide › ignores a remembered rider side when the account has no rider row` |
| Rider row, nothing remembered → rider | `resolveSide › opens a rider on the rider side by default` |
| Rider row, remembered customer → customer | `resolveSide › keeps a rider on the ordering side they left` |
| Draft rider row (stopped after the tier step) → rider side, lock required | `resolveSide › treats a draft rider row as a rider` / `appLockRequiredFor › requires a lock from the draft step` |
| Pending / resubmit / rejected / suspended rider can switch | `canSwitchSide › true for every kyc status once a rider row exists` |
| Lock required for a rider on the customer side | `appLockRequiredFor › requires a lock for a rider on either side` |
| Customer-only account: lock optional | `appLockRequiredFor › keeps the lock optional with no rider row` |
| Rider push tapped while on customer side → switch + route | `pushTarget › job_picked opens the rider side and Jobs` |
| Customer push tapped while on rider side → switch + errand | `pushTarget › delivered opens the customer side and the errand` |
| Rider push on an account with no rider row → ignored | `pushTarget › ignores a rider push for an account without a rider row` |
| `job_picked` banner on customer side shown, on rider side hidden | `showPushInForeground › shows job_picked only off the rider side` |

App (Vitest, `apps/mobile/src/lib/*.test.ts`):

| Case | Test |
|------|------|
| Sign out as customer, sign in as rider on the same phone → rider side, lock first | `entryRoute › another account on the phone gets its own side and lock rule` |
| Rider pending KYC → review, and switching to ordering reaches Name/Home | `entryRoute › pending rider lands on review and can order` |
| Rider with no lock on customer side → set-pin | `entryRoute › sends a rider to set a PIN on either side` |
| No rider row → customer steps, never `/(rider)/onboarding/tier` | `entryRoute › a customer is never sent to rider registration` |
| Waits while standing or remembered side load | `entryRoute › waits for the rider standing and remembered side` |
| Remembered side is per account | `side-memory › keeps one side per account id` |
| Switching to ordering while online goes offline first; blocked on active job | `side-switch › goes offline before ordering` / `› refuses while a job is active` |
| Rider standing read fails, nothing remembered → retry, not rider gate | `entryRoute › a failed rider read with no remembered side offers a retry` |
| Rider standing read fails, side remembered → that side | `entryRoute › a failed rider read keeps the remembered side` |
| Sign-out while online → offline before token unregistered | `auth › signing out takes an online rider offline first` |
| Push tap needing a switch during an active job → refused | `side-switch › a push tap cannot switch sides during an active job` |

Push token moving between accounts: already covered server-side by `register_push_token` (token ownership moves on
conflict) and its SQL test; add an app test `push › re-registers this phone for the new account after a sign-in`
(PushBridge registers once per `user.id`). SQL: no new tests (no migration).

Existing tests edited (log in `docs/team/TEST_CHANGES.md`): `app-lock.test.ts` (`appLockRequired`), `push.test.ts`
(flavor parameter), `entry-route.test.ts` (flavor field), `auth-shell` steps if tested.

## Docs to change (same PR as the code)

- `docs/DECISIONS.md`: ADR-002 → "Superseded by ADR-043"; new **ADR-043 — One Norte app; the account decides the
  screens** (this design's decisions).
- `docs/FEATURES.md` + `docs/PHASE1_STATUS.md`: add F1.13.
- `AGENTS.md`: Commands (`live`, `dev`), repo map line for `apps/mobile`.
- `README.md`: "Run the projects" §4 (one app, two data modes), config table (`app.config.ts` row, `.env` row drops
  `EXPO_PUBLIC_APP_FLAVOR`), "Push notifications" (one `eas init`, one Firebase app, one FCM upload), repo map.
- `docs/ARCHITECTURE.md` (mobile line), `docs/TESTING.md` (nightly: one APK), `docs/PILOT_CHECKLIST.md` (rows naming
  the customer/rider app become "on the customer side / rider side"; add a side-switch row).
- `docs/SCALABILITY.md` only if it names flavors (check).

## Constraints and coordination

- **Dev B** owns the auth-flow and splash work (`src/lib/entry-route.ts`, `(auth)` screens, `useAdvance`); that work is
  merged into staging, but tell Dev B on the WORKBOARD before starting so no one is mid-edit there.
- Build after push is confirmed on a phone (the rider dev build), so a push problem isn't confused with this change.
- No `OPEN` row in `docs/BLUEPRINT_ALIGNMENT.md` touches this; P4 (roles) stays "customer + rider in mobile".

## Left to the builder

- Exact copy for "Become a rider", "Switch to ordering/riding", the offline prompt and the active-job block.
- Where the switch sits in each side's Account screen.
- Suspension: `RiderStanding` holds `kycStatus` only; a suspended rider stays on the rider side (the gate explains)
  and keeps the required lock. If a later rule needs suspension separately, add it then.
- Whether `RiderEntry` gains `"none"` or a separate `standing` read is cleaner, as long as the tests above hold.
