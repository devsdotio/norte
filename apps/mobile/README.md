# @norte/mobile

Expo (React Native) with **customer** and **rider** build flavors (ADR-002). Expo Router route groups: `(customer)`, `(rider)`, shared `(auth)` for F1.1 phone OTP.

## Setup

1. Copy env from root Supabase project:

```bash
cp .env.example .env
# EXPO_PUBLIC_SUPABASE_URL=...
# EXPO_PUBLIC_SUPABASE_ANON_KEY=...
```

2. Install from monorepo root:

```bash
pnpm install
```

3. Run (pick flavor and data mode; stop Expo before any `pnpm install`):

```bash
pnpm --filter @norte/mobile live:customer   # hosted Supabase
pnpm --filter @norte/mobile live:rider      # hosted Supabase
pnpm --filter @norte/mobile dev:customer    # prototype: in-memory fake backend
pnpm --filter @norte/mobile dev:rider       # prototype
```

**Prototype mode** (`src/prototype/`) is on by default in development: no network, fake riders and
errands, state resets on reload. `EXPO_PUBLIC_PROTOTYPE=0` (set by `live:*`) uses Supabase.

Tests: `pnpm --filter @norte/mobile test` (Vitest, `src/**/*.test.ts`).

### Phone OTP (F1.1) — fix “Unsupported phone provider”

That error means **Phone auth is off** on the Supabase project your `EXPO_PUBLIC_*` URL points to (not a bug in the app).

**Option A — Dev / pilot without SMS (fastest)**

1. [Supabase Dashboard](https://supabase.com/dashboard) → your project → **Authentication** → **Sign in / Providers** → **Phone**.
2. Turn **Enable Phone provider** on (save).
3. In **Test phone numbers** (same area), add your number in **E.164** form, e.g. `+639171234567`, and a fixed OTP e.g. `123456`.
4. In the app, enter `09171234567` (or your test number) → **Send code** → enter `123456` on the verify screen. No SMS is sent; Supabase accepts only that pair.

**Option B — Real SMS (Bogo pilot)**

1. Enable Phone provider (step 1–2 above).
2. Configure **Twilio** in that Phone panel (or **Auth → Hooks → Send SMS** with Semaphore/Twilio — see `docs/OPEN_QUESTIONS.md`).
3. PH numbers must be sent as **+63…** (the app normalizes `09…` automatically).

**Local Supabase** (`npx supabase start`): uncomment `[auth.sms.test_otp]` in `supabase/config.toml`, set `enable_signup = true` under `[auth.sms]`, point mobile `.env` at local URL/anon key.

## Rider onboarding (F1.2 / F1.3)

Rider flavor: after OTP, display name + tier → `rider_profiles` insert with `kyc_status = draft` → unit details (tiers 2–4) → six in-app camera captures (gov ID, license front/back, OR, CR, selfie; tier 1 = ID + selfie) posted to the `kyc-upload` Edge Function → consent → `rider_submit_kyc()` moves the rider to `pending` → web-admin **KYC queue** reviews each document (ADR-017/018). Deploy `kyc-upload` first or uploads fail.

## Maps (ADR-025)

`src/features/map/`: MapLibre GL JS (pinned, Subresource Integrity) with OpenFreeMap tiles inside
`react-native-webview` (sandboxed iframe on web). Works in Expo Go; no API key, no cost.
`PinPickerModal` places drop-off/store pins; the Pabili form asks the server for the fee
(`src/lib/delivery-quote.ts` → `quote_delivery`) and orders with that quote. Rider job cards show the
pins and open Google Maps directions by plain link. Map centre: `PHASE1_BOGO.mapCenter`.

## EAS

Configure separate EAS profiles: `customer`, `rider` with `EXPO_PUBLIC_APP_FLAVOR` in `eas.json` (not added yet).

See `docs/ARCHITECTURE.md` and `AGENTS.md`.