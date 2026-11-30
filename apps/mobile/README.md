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

3. Run (pick flavor):

```bash
pnpm --filter @norte/mobile dev:customer
pnpm --filter @norte/mobile dev:rider
```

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

Rider flavor: after OTP, tier + display name → `rider_profiles` insert with `kyc_status = pending` → upload ID + license to `kyc-documents` (F1.4) → visible in web-admin **KYC queue** with signed preview links.

## EAS

Configure separate EAS profiles: `customer`, `rider` with `EXPO_PUBLIC_APP_FLAVOR` in `eas.json` (not added yet).

See `docs/ARCHITECTURE.md` and `AGENTS.md`.