# @sugo/mobile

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
pnpm --filter @sugo/mobile dev:customer
pnpm --filter @sugo/mobile dev:rider
```

Phone auth requires Supabase Auth **Phone** provider enabled (and SMS gateway in prod).

## Rider onboarding (F1.2 / F1.3)

Rider flavor: after OTP, tier + display name → `rider_profiles` insert with `kyc_status = pending` → upload ID + license to `kyc-documents` (F1.4) → visible in web-admin **KYC queue** with signed preview links.

## EAS

Configure separate EAS profiles: `customer`, `rider` with `EXPO_PUBLIC_APP_FLAVOR` in `eas.json` (not added yet).

See `docs/ARCHITECTURE.md` and `AGENTS.md`.