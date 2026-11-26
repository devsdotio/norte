# Supabase

Initialize when ready:

```bash
npx supabase init
npx supabase start
```

Planned:

- PostGIS extension and driver location / matching functions (F5.2)
- RLS policies per role (customer, driver, merchant, admin)
- Storage buckets: `kyc-documents` (private), `proof-of-delivery` (private)
- Edge Functions: `match-drivers`, `xendit-webhook`

Keep migrations in `supabase/migrations/` and document breaking changes in PRs.