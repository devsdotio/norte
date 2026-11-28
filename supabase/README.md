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
- Breaking changes: update `docs/DECISIONS.md` if architectural, `@sugo/shared` + tests same PR.

```bash
npx supabase db reset   # local only — applies migrations + seed
npx supabase db diff    # optional — capture dashboard drift back to SQL
```

## Planned capabilities

- PostGIS rider discovery (`ST_DWithin`, tier, toggles, float) — F5.2
- Transactional accept/confirm errand + float reserve/release
- Storage: `kyc-documents`, `proof-of-delivery` (private buckets; paths in DB)
- Edge Functions (stateless): `match-riders`, `reserve-float`, `xendit-webhook`

Use **Supavisor pooler** for Edge Functions and web-admin server routes (`docs/DATABASE.md`).

## Environments

Separate Supabase projects for local/dev, staging, production (`docs/ARCHITECTURE.md`). Never commit service role keys.