import { handleReconcile } from "./reconcile.ts";

/**
 * The PayMongo sweep (every 10 minutes) and daily reconciliation (03:00 Manila) (F6.3, ADR-066). Called by Postgres
 * (pg_cron + pg_net, `payment_reconcile_dispatch`) with the `payment_reconcile_settings` secret as a bearer, not a
 * user JWT (`verify_jwt = false`); all logic lives in `reconcile.ts` (tested with `pnpm test:functions`).
 *
 * Secrets (`npx supabase secrets set …`):
 *   RECONCILE_SECRET     the same value as payment_reconcile_settings.auth_secret
 *   PAYMONGO_SECRET_KEY  sk_test_… or sk_live_…
 *   PAYMONGO_MODE        "test" or "live"; must match the key
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleReconcile(request, {
    env: {
      reconcileSecret: Deno.env.get("RECONCILE_SECRET"),
      secretKey: Deno.env.get("PAYMONGO_SECRET_KEY"),
      mode: Deno.env.get("PAYMONGO_MODE"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
