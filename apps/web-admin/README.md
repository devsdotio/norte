# Norte web-admin

Next.js App Router — Bogo pilot ops (KYC, errands, zones).

## Run

```bash
# from repo root
pnpm install
cp .env apps/web-admin/.env.local   # add NEXT_PUBLIC_* + SUPABASE_SERVICE_ROLE_KEY
pnpm --filter @norte/web-admin dev
```

Open [http://localhost:3001](http://localhost:3001).

## Stack

- Tailwind (reference logistics dashboard layout; Norte brand tokens)
- `@norte/shared` for `PHASE1_BOGO`, colors
- Supabase SSR clients in `src/lib/supabase/` — wire KYC list next

## F7.4

Admin uses **service role on server routes only** per `docs/DATABASE.md`.