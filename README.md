# Norte

**Pasabuy and delivery** for Bogo City (pilot) → **4th District, North Cebu**.

Customers pick a rider → rider confirms → buys and/or picks up → pays per [docs/PAYMENTS.md](./docs/PAYMENTS.md) (COD float, prefund, or delivery-only).

## Docs

| Document | Description |
|----------|-------------|
| [AGENTS.md](./AGENTS.md) | AI + dev instructions |
| [docs/team/WORKBOARD.md](./docs/team/WORKBOARD.md) | **Who is working on what right now** |
| [docs/BLUEPRINT_ALIGNMENT.md](./docs/BLUEPRINT_ALIGNMENT.md) | Concept PDF vs repo — decisions |
| [docs/AI_WORKFLOW.md](./docs/AI_WORKFLOW.md) | Claude Code, MCP, Obsidian setup |
| [docs/PRODUCT.md](./docs/PRODUCT.md) | Product & tiers |
| [docs/PAYMENTS.md](./docs/PAYMENTS.md) | **Cash on hand, settlement modes** |
| [docs/PILOT.md](./docs/PILOT.md) | Bogo MVP scope |
| [docs/FEATURES.md](./docs/FEATURES.md) | Feature tracker |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Stack |
| [docs/DATABASE.md](./docs/DATABASE.md) | **Schema, indexes, RLS, optimization** |
| [docs/SCALABILITY.md](./docs/SCALABILITY.md) | **Traffic growth & capacity** |
| [docs/PHASE1_LOCKED.md](./docs/PHASE1_LOCKED.md) | Locked Bogo pilot numbers |
| [docs/PHASE1_STATUS.md](./docs/PHASE1_STATUS.md) | **What's done / next / gaps** |
| [docs/TESTING.md](./docs/TESTING.md) | Testing policy |
| [docs/MODULES.md](./docs/MODULES.md) | Extensibility |
| [docs/DECISIONS.md](./docs/DECISIONS.md) | ADRs |

**Start with [docs/PHASE1_STATUS.md](./docs/PHASE1_STATUS.md)** — it is the live "done / next / gaps" list.

## Quick start

The team works against the **hosted** Supabase project (no Docker needed). With the env files
in place (step 2 below):

```bash
pnpm install                                   # stop any running Expo server first (Windows file locks)
pnpm --filter @norte/mobile live               # the Norte app on hosted data → scan the QR in Expo Go
pnpm --filter @norte/web-admin dev             # admin → http://localhost:3001
```

> If `@norte/shared` fails to resolve after pulling the `sugo` → `norte` rename, the workspace
> links in `node_modules` are stale — rerun `pnpm install --frozen-lockfile`.

## Run the projects

### 0. Prerequisites

| Tool | Version | Needed for |
|------|---------|------------|
| Node | 20 (see `.nvmrc`) | everything |
| pnpm | 9.15.x (`packageManager`) | everything |
| Supabase CLI | via `npx supabase` | migrations, hosted SQL tests, Edge Functions |
| Expo Go or an EAS dev build | current | mobile (the map works in Expo Go, no key) |
| Docker | optional | only for a local Supabase stack |
| Android Studio / Xcode | optional | emulators, native builds |

### 1. Database (hosted)

```bash
npx supabase link --project-ref <ref>          # once per machine
npx supabase migration list --linked           # what hosted has vs supabase/migrations
pnpm test:db:hosted                            # SQL tests on hosted, rolled back (see below)
npx supabase db push --linked                  # apply new migrations, in filename order
npx supabase functions deploy kyc-upload       # rider KYC uploads fail without it
```

#### Real SMS (Semaphore) — F1.1, ADR-041

**Hosted state (2026-12-26):** `send-sms` deployed, its three secrets set (sender `NORTE`), Send SMS hook
configured. **Waiting on Semaphore credits and sender approval**; keep the hook off until then, or every real-number
sign-in fails. Test numbers work either way.

Off on hosted until Semaphore has credits **and** an approved sender name; until then only test
numbers can sign in. In order:

1. **Semaphore:** apply for a sender name (e.g. `NORTE`, up to 5 business days to approve; without
   one Semaphore refuses to send), buy credits (1 per code on the default route), copy the API key.
2. **Deploy** the function: `npx supabase functions deploy send-sms --no-verify-jwt`
3. **Hook:** Dashboard → Authentication → Hooks → Add hook → **Send SMS** → HTTPS, URL
   `https://<ref>.supabase.co/functions/v1/send-sms`, generate a secret. Leave it **off** until step 5:
   on with no key, real-number sign-ins fail (they don't work yet anyway); test numbers never use it.
4. **Secrets:**
   ```bash
   npx supabase secrets set SEND_SMS_HOOK_SECRETS="v1,whsec_…" SEMAPHORE_API_KEY="…" SEMAPHORE_SENDER_NAME="NORTE"
   # optional: SEMAPHORE_ROUTE=otp (Semaphore's OTP route, 2 credits per code)
   ```
5. **Turn the hook on**, sign in with your own number in `live`, check the SMS arrives,
   and read Edge Functions → send-sms → Logs (`sent to 63917•••••67 …` or the Semaphore error).
6. Before the pilot: remove hosted **test phone numbers** that real people could use, and check
   Auth → Rate limits (SMS per hour) and the OTP expiry.

Locally the hook is off; to try it in log mode (prints the code, texts nothing), follow the comment
above `[auth.hook.send_sms]` in `supabase/config.toml`. CI does the same when started by hand (ADR-047).

#### Push notifications (Expo + Firebase) — F5.6, ADR-032

Built but off until the Expo projects, Firebase and the send-push settings exist; until then pushes
wait in `push_outbox` and nothing is sent. Android first (iPhone also needs an Apple Developer account).
In order:

1. **Expo:** create an account, `npx eas login`, then in `apps/mobile` run `eas init` once (slug `norte`,
   project `@rrndxx/norte`). Paste the project id into `easProjectId` in `apps/mobile/app.config.ts`.
   The old projects `@rrndxx/norte-customer` and `@rrndxx/norte-rider` are archived after the phone check.
2. **Firebase:** one project, one Android app `com.norte`; download
   `google-services.json` to `apps/mobile/google-services.json` and commit it (public identifiers).
3. **FCM key:** Firebase → Project settings → Service accounts → generate a private key (a secret: never
   commit it). Upload it once for the EAS project: `eas credentials` → Android → Google Service Account →
   FCM V1 → upload.
4. **Build env:** `eas env:create` for `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY`
   (environments `development` and `preview`).
5. **Builds:** `eas build --profile development --platform android` (or `preview` for an APK without
   the dev menu). Install from the link EAS prints.
6. **Server:** apply the migration (`20251211090000`, `db push` after `test:db:hosted`), deploy
   `npx supabase functions deploy send-push --no-verify-jwt`, pick a secret (16+ characters), then
   `npx supabase secrets set PUSH_WEBHOOK_SECRET="…"` and in the SQL editor:
   ```sql
   insert into public.push_settings (function_url, auth_secret)
   values ('https://<ref>.supabase.co/functions/v1/send-push', '<the same secret>');
   ```
7. **Check:** sign in on the build as a rider (allow notifications), close Norte, pick that rider from a
   customer account on another phone; the push should arrive. Edge Functions → send-push → Logs shows each run; waiting or
   failed pushes are in `push_outbox` (`last_error`).

#### Online top-ups through PayMongo (GCash, Maya, QR Ph) — F6.3, ADR-066

Riders pay for commission credit on a PayMongo checkout page; Norte adds the credit once its server has fetched
the checkout from PayMongo and it matches. Norte absorbs PayMongo's fee. Replaces Xendit (ADR-053, its functions are
gone; old Xendit rows stay as history).

**Hosted state (2026-12-28):** migration `20260111090000` applied and the three `paymongo-*` functions deployed (Xendit functions
and `XENDIT_*` secrets removed). Online top-ups are **off**; riders use the manual GCash path until steps 3–6 are done. Until the
`PAYMONGO_*` secrets are set, `paymongo-reconcile` answers "not configured", so the `payment-sweep` job shows as failing on Monitoring. Start in PayMongo's test mode; switch to live only with a live key.

1. **Migration:** `20260111090000_paymongo_topups.sql` (`db push` after `test:db:hosted`). Deploy order: `db push`
   **first**, then the web-admin deploy (it reads the renamed columns and RPCs), then the app build or OTA update.
2. **Functions:** `npx supabase functions deploy paymongo-topup`, then
   `npx supabase functions deploy paymongo-webhook --no-verify-jwt` and
   `npx supabase functions deploy paymongo-reconcile --no-verify-jwt`.
   Remove the old ones: `npx supabase functions delete xendit-topup` (and `xendit-webhook`, `xendit-reconcile`).
3. **Webhook:** in the PayMongo dashboard → Developers → Webhooks, add
   `https://<ref>.supabase.co/functions/v1/paymongo-webhook` for the event **`checkout_session.payment.paid`** only.
   Copy its **secret key** (`whsk_…`): that is `PAYMONGO_WEBHOOK_SECRET`.
4. **Secrets** (never commit them; `TOPUP_RETURN_BASE_URL` and `RECONCILE_SECRET` are already set):
   `npx supabase secrets set PAYMONGO_SECRET_KEY="sk_test_…" PAYMONGO_MODE="test" PAYMONGO_WEBHOOK_SECRET="whsk_…"`.
   `PAYMONGO_MODE` must match the key (`sk_test_…` = `test`, `sk_live_…` = `live`); it also picks which part of
   PayMongo's signature is checked. Then unset the old ones:
   `npx supabase secrets unset XENDIT_SECRET_KEY XENDIT_MODE XENDIT_WEBHOOK_TOKEN`.
   `TOPUP_RETURN_BASE_URL` is the admin site (https://norte-express.vercel.app), which serves `/pay/return`.
5. **Cron target:** the migration repoints `payment_reconcile_settings` (was `xendit_settings`) at
   `paymongo-reconcile` with the same secret. Check: `select function_url from public.payment_reconcile_settings;`.
   Jobs `payment-sweep` (every 10 minutes) and `payment-daily` (03:00 Manila) replace `xendit-sweep` / `xendit-daily`.
6. **Switch on:** Admin → Settings → Payment → **Pay online (PayMongo)**. Edge Functions → paymongo-reconcile → Logs
   shows each run; runs and findings are in `payment_reconciliation_runs` / `_items` and on the Monitoring page.
7. **Re-running a daily check by hand** (a missed or failed 03:00 run). `day` is a finished Manila day; leave it
   out for yesterday. Items are idempotent, so a re-run doesn't duplicate findings:
   ```bash
   curl -X POST "https://<ref>.supabase.co/functions/v1/paymongo-reconcile" \
     -H "Authorization: Bearer $RECONCILE_SECRET" -H "Content-Type: application/json" \
     -d '{"kind":"daily","day":"YYYY-MM-DD"}'
   ```
   It answers `{runId, checked, mismatches, errors}`.

How it works: a PayMongo checkout session never expires on its own. Norte keeps its own expiry (Settings →
Online checkout expiry); the sweep expires the session at PayMongo after that, or as soon as the rider cancels, and a
payment made before then is still credited. Account deletion waits until PayMongo has closed every checkout of the rider.
The fee is read from the payment (amount − net amount) when it is credited, so the dashboard shows it the same day.

Before pushing a new migration, test it on hosted without applying it:

```bash
node scripts/test-db-hosted.mjs --with-migration supabase/migrations/<new>.sql
```

Each test file runs in one transaction that is never committed — nothing is written
([`docs/TESTING.md`](./docs/TESTING.md#database-tests-without-docker)).

#### Admin Monitoring page — F7.8, ADR-060

Web-admin → **Monitoring** reads Sentry and the database live on every visit. The database part works once
`20260109090000_admin_monitoring.sql` is on hosted. For the Sentry part:

1. Sentry → Settings → Developer Settings → **Custom Integrations** → **Create New Integration** → **Internal
   Integration**, name `norte-admin-monitoring`, permissions **Issue & Event: Read** and **Project: Read**, nothing else.
   Save, then copy its token.
2. Vercel → `norte-admin` → Settings → Environment Variables: `SENTRY_API_TOKEN` = the token, **Sensitive**,
   Production and Preview. Redeploy. (Optional `SENTRY_API_URL`, default `https://us.sentry.io`.)
3. For local admin dev, put the same line in `apps/web-admin/.env.local`.

Without the token the page says Sentry isn't connected and still shows the database checks.

#### Crash reporting (Sentry) — ADR-058

Project `norte-wv/norte-mobile` on sentry.io. Reports are scrubbed on the phone (`apps/mobile/src/lib/crash-scrub.ts`):
no user, phone, email, location or token is sent. Prototype mode sends nothing.

- **Once:** in Sentry → Settings → Auth Tokens, create an organization token, then add it to EAS (never to the repo):
  `eas env:create --name SENTRY_AUTH_TOKEN --value <token> --environment preview --environment production --visibility sensitive`.
  Without it, `preview` and `production` builds fail at the source map upload. `development` builds don't upload.
- **After `eas update`:** upload that update's source maps with
  `eas env:exec production 'npx @sentry/expo-upload-sourcemaps dist'` (or `preview`).
- **Check:** a new build reports to Sentry → Issues; the environment is the build's channel.

#### Production builds and over-the-air updates

Profiles in `apps/mobile/eas.json` (ADR-057): `development` (dev client), `preview` (installable APK) and
`production` (Play Store app bundle). Each build carries the update **channel** of the same name. Version codes are
kept by EAS (`appVersionSource: remote`, `autoIncrement` on production); the first remote build asks to start from
the current value.

- **Production env:** `eas env:create` for `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the
  `production` environment (the Pro production project once it exists).
- **Store build:** `eas build --profile production --platform android`, then upload or `eas submit`.
- **JS-only fix to installed phones:** `eas update --channel preview --environment preview --message "…"`; check it on a
  preview build, then the same for `production`. A release build downloads it in the background and runs it on the
  next cold start (up to two restarts).
- **Native changes need a new build, not an update:** a new native module, permission, config plugin or SDK. Bump
  `version` in `app.config.ts` for that build: the runtime version follows it (`appVersion` policy), so older
  builds never receive JS that needs native code they don't have.

#### Background rider location — F5.3

Android riders who allow location "all the time" keep sending their position while online with Norte in the
background or closed (ADR-056). It needs a **new native build** (`eas build --profile development --platform android`,
or `preview`): Expo Go has no background services, and the permissions come from `app.config.ts`. To try it: go
online, tap **Stay online with Norte closed** on rider Home, choose **Allow all the time**, then leave the app; the
"Norte: you're online" notification shows while it runs, and going offline removes it. Also check that it keeps
sending after `adb shell am kill com.norte` (Android restarting the app for the service), and that after a reboot the
notification is gone until Norte is opened again. The task is defined in `apps/mobile/index.js` (the app entry), not in a
screen.

Before the Play Store listing, fill in **App content → Location permissions** in the Play Console (background location
for "riders' live location while online so customers can book them") and attach a short video of that flow.

#### Photo retention — F7.7

Order photos (receipts, pickup/delivery and seller proofs, item photos, chat photos) are removed **90 days after
the errand ends** (`PHASE1_BOGO.orderPhotoRetentionDays`); errands with an open to-settle case, handoff review, chat report
or wrong-pin report keep theirs. Off until the function and its settings row exist:

1. **Migration:** `20260107090000` (`db push` after `test:db:hosted`).
2. **Function:** `npx supabase functions deploy purge-photos --no-verify-jwt`.
3. **Secret** (one you pick, 16+ characters; never commit it): `npx supabase secrets set PURGE_SECRET="…"`.
4. **Settings row** (SQL editor), the same secret:
   `insert into public.photo_purge_settings (function_url, auth_secret) values ('https://<project>.supabase.co/functions/v1/purge-photos', '<PURGE_SECRET>') on conflict (id) do update set function_url = excluded.function_url, auth_secret = excluded.auth_secret, updated_at = now();`

The `photo-purge` cron runs at 03:17 Manila; check the function's logs for "removed N".

KYC retention (F1.16, ADR-055) uses the same function and secret: migration `20260108090000` adds cron
`kyc-purge` (03:47 Manila), which posts `{"job":"kyc"}`. After `db push`, redeploy `purge-photos`; nothing else to set.

Then confirm the `kyc-documents` and `errand-receipts` buckets, the pg_cron jobs
(`expire-stale-rider-confirms`, `purge-delivery-quotes`, `push-dispatch`, `push-purge`, `expire-customer-vouchers`, `payment-sweep`, `payment-daily`, `photo-purge`, `kyc-purge`) and promote the first admin — see
[`supabase/README.md`](./supabase/README.md).

Vouchers (F9.1) need one Vault secret before the welcome claim works — a long random string, never committed:

```sql
select vault.create_secret('<long random string>', 'voucher_phone_pepper');
```

Optional local stack (Docker): `npx supabase start` then `npx supabase db reset` (migrations + `seed.sql`).

### 2. Environment

Copy keys from [`.env.example`](./.env.example) into the app files. They are git-ignored —
never commit them.

| File | Keys |
|------|------|
| `apps/mobile/.env` | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, optional `EXPO_PUBLIC_PROTOTYPE` |
| `apps/web-admin/.env` | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` |
| root `.env` | service role, DB password for scripts/hosted CLI |
| EAS environment variable (ADR-035, amended) | `GOOGLE_MAPS_ANDROID_API_KEY`: Google Cloud key for the native Android map, restricted to Android app `com.norte` + the build's SHA-1 fingerprints (`eas credentials` shows them) and to **Maps SDK for Android** only. `eas env:create --name GOOGLE_MAPS_ANDROID_API_KEY --visibility sensitive` (environments `development`, `preview`, `production`); read at build time by `app.config.ts`, so a new build is needed. Without it the build keeps the OpenFreeMap map |
| Edge Function secrets (planned, ADR-035/036) | **Google server key** (Routes, Places) for `road-quote` and `place-search`: set with `npx supabase secrets set`, never in an app file. A **Google browser key** (restricted to the admin origin) only if web-admin moves to Google maps |

Only the anon key belongs in `EXPO_PUBLIC_*` / `NEXT_PUBLIC_*`. The service role key is
server-only. No map key is needed (OpenFreeMap, ADR-025).

### 3. Web admin — http://localhost:3001

```bash
pnpm --filter @norte/web-admin dev
```

**Hosted (since 2026-12-26, ADR-059):** https://norte-admin-weld.vercel.app — Vercel project `norte-admin` (team "Norte",
account norte.support), root `apps/web-admin`, functions in Tokyo (`hnd1`, next to Supabase `ap-northeast-1`).
Every push to `main` deploys it; other branches get preview links. Environment variables live in Vercel → Project →
Settings: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public) and `SUPABASE_SERVICE_ROLE_KEY`
(sensitive, Production + Preview; never in the repo). `/pay/return` (PayMongo's return page) must stay public: Vercel's deployment
protection covers previews only.

Sign in at `/login` with a user whose `profiles.role = 'admin'`
([first admin steps](./supabase/README.md#first-admin-user-web-admin)). Delivery fares are set
per zone under **Zones** (versioned, ADR-026) — not in a config file.

### 4. Mobile — one app, two data modes

| Command | Data |
|---------|------|
| `pnpm --filter @norte/mobile live` | hosted Supabase |
| `pnpm --filter @norte/mobile dev` | **prototype**: in-memory fake backend |

- One app, "Norte" (`com.norte`, ADR-043). The account decides the screens: any rider row opens
  the rider side, everyone else the customer side; Account switches sides. There are no flavors.
- **Prototype mode** is on by default in development (`src/prototype/mode.ts`: on when `__DEV__` and
  `EXPO_PUBLIC_PROTOTYPE` is not `0`), so `dev` is prototype. `live` sets `EXPO_PUBLIC_PROTOTYPE=0`
  and uses the real backend; EAS builds set it to `0` too. Prototype data resets when the app reloads.
- Run one Expo server at a time, and stop it before `pnpm install`.
- Expo Go is fine for screens, the map and GPS; use an EAS dev build for release-like testing of
  app identity (`eas.json` has `development` and `preview` profiles).

Phone OTP needs the **Phone provider** enabled on the Supabase project (test OTP numbers are
enough) — see [`apps/mobile/README.md`](./apps/mobile/README.md).

### Scripts

Root (`pnpm <script>`):

| Script | What it does |
|--------|--------------|
| `typecheck` | mobile, shared, web-admin |
| `test` | Vitest: `@norte/shared` and `@norte/mobile` |
| `check:tests` | no existing test removed or renamed ([`docs/TESTING.md`](./docs/TESTING.md)) |
| `test:scripts` | tests for the check above |
| `test:db:hosted` | `supabase/tests/*.sql` on the linked hosted project, rolled back (no Docker) |
| `test:db` | same tests on a local stack (Docker; CI uses this) |
| `test:e2e` | rider flow end to end (`scripts/e2e/rider-flow.mjs`) |
| `lint`, `build` | all packages via Turborepo |
| `dev` | every package's `dev` at once — prefer the per-app commands above |
| `format` | Prettier on the whole repo (reformats untouched lines; prefer formatting only your files) |
| `setup:ai` | once per dev: knowledge graph + git hooks |

Mobile (`pnpm --filter @norte/mobile <script>`): `live`, `dev`, `android`, `ios`, `test`, `typecheck`, `lint`.
Web admin (`pnpm --filter @norte/web-admin <script>`): `dev`, `build`, `start` (port 3001), `typecheck`, `lint`.

### Config files

| File | Holds |
|------|-------|
| `apps/mobile/app.config.ts` | app name "Norte", scheme `norte`, package id `com.norte`, `easProjectId` |
| `apps/web-admin/next.config.ts` | Next.js settings |
| `supabase/config.toml` | Supabase CLI / local stack settings |
| `packages/shared/src/config/pilot-bogo.ts` | `PHASE1_BOGO`: zone slug, timeouts, cash caps, map centre ([`docs/PHASE1_LOCKED.md`](./docs/PHASE1_LOCKED.md)) |
| `.npmrc` | `node-linker=hoisted` — every package installs into the root `node_modules` |
| `.github/workflows/ci.yml` | CI, by hand only (ADR-047): `verify` (typecheck, tests) and `database` (SQL tests + e2e on a local stack). Locally: `pnpm verify` |

### Checks before a PR

```bash
pnpm typecheck
pnpm test
pnpm check:tests
pnpm test:db:hosted        # when the PR touches supabase/ (add --with-migration for unapplied ones)
```

## Monorepo

```
apps/mobile       Expo RN — one app, customer and rider sides
apps/web-admin    Next.js App Router — admin ops (port 3001)
packages/shared   @norte/shared — domain, PHASE1_BOGO, Zod, Vitest
supabase/         Postgres migrations, SQL tests, Edge Functions
scripts/          check-tests, hosted SQL test runner, e2e
```

## Contributing

[CONTRIBUTING.md](./CONTRIBUTING.md)
