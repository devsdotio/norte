# Supabase

**Canonical data design:** `docs/DATABASE.md`  
**Capacity / Realtime:** `docs/SCALABILITY.md`

## Initialize

Already initialized. Local stack:

```bash
npx supabase start
npx supabase db reset   # applies supabase/migrations/* + seed.sql
```

Link remote project (one-time):

```bash
npx supabase link --project-ref <your-ref>
npx supabase db push    # apply migrations to linked project
```

## Migrations

- Files live in `supabase/migrations/` — one logical change per file.
- First slices: extensions (PostGIS), `profiles`, `rider_profiles`, `service_zones`, `rider_presence`, `errands`, RLS, then match/accept RPCs.
- PRs must include RLS + indexes per `docs/DATABASE.md` checklist.
- Breaking changes: update `docs/DECISIONS.md` if architectural, `@norte/shared` + tests same PR.

```bash
npx supabase db reset   # local only — applies migrations + seed
npx supabase db diff    # optional — capture dashboard drift back to SQL
```

## Capabilities

- ✅ PostGIS rider discovery (`ST_DWithin`, tier, toggles, float) — `match_riders_nearby`, F5.2
- ✅ Transactional pick/accept/confirm errand + float reserve/release (`customer_select_rider`, `rider_accept_errand`, `release_errand_float`)
- ✅ Storage: `kyc-documents` (2 MB, JPEG only, written by `kyc-upload`) and `errand-receipts` — private buckets, paths in DB
- ⬜ `proof-of-delivery` bucket (F3.4)
- ✅ Edge Function `kyc-upload` — magic-byte check, JPEG re-encode (EXIF/GPS stripped), server-written SHA-256 and review reset
- ⬜ Edge Functions (`match-riders`, `reserve-float`, `xendit-webhook`) — the RPCs do this work today

Use **Supavisor pooler** for Edge Functions and web-admin server routes (`docs/DATABASE.md`).

## Edge Functions

`kyc-upload` is the only function. It expects JWT verification on and reads the
platform-injected `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.

```bash
npx supabase functions deploy kyc-upload   # linked project
npx supabase functions serve kyc-upload    # local, after `supabase start`
```

Since `20251201120000_kyc_upload_hardening.sql` the bucket and table reject client
writes, so rider KYC uploads fail until this function is deployed.

## Environments

Separate Supabase projects for local/dev, staging, production (`docs/ARCHITECTURE.md`). Never commit service role keys.

**Local web-admin login:** `supabase/config.toml` sets `site_url = http://127.0.0.1:3000`
while web-admin runs on **3001**. Point `site_url` / `additional_redirect_urls` at 3001 if you
use email links (recovery/invite) locally; password login needs no redirect.

## Verify hosted project

1. **Migrations** — every file in `supabase/migrations/`, in filename order, in **Database → Migrations**. The `rider_confirm_expiry` migration also schedules a `pg_cron` job (`expire-stale-rider-confirms`, every minute) where pg_cron is available.
2. **Storage** — private bucket `kyc-documents` (2 MB, JPEG only; written by `kyc-upload`).

```bash
npx supabase migration list   # when linked
```

SQL editor:

```sql
select id, public, file_size_limit from storage.buckets where id = 'kyc-documents';
```

## First admin user (web-admin)

1. **Authentication → Users** — create email + password user.
2. Ensure `public.profiles` row exists (signup trigger or `ensure_user_profile`).
3. Promote (SQL editor — migration `profiles_role_ops_bypass` must be applied):

```sql
select public.set_profile_role('<auth-user-uuid>', 'admin');
-- or:
update public.profiles set role = 'admin' where id = '<auth-user-uuid>';
```

Sign in at `apps/web-admin` `/login`. Service-role KYC routes require an admin session (`middleware.ts`).