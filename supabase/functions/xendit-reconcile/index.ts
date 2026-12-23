import { handleReconcile } from "./reconcile.ts";

/**
 * The Xendit sweep (every 10 minutes) and daily reconciliation (03:00 Manila) (F6.3). pg_cron calls this through
 * `xendit_reconcile_dispatch()` with the `xendit_settings` secret as a bearer, not a user JWT (`verify_jwt = false`);
 * all logic lives in `reconcile.ts` (tested with `pnpm test:functions`).
 *
 * Secrets (`npx supabase secrets set …` on hosted; `supabase/functions/.env` locally):
 *   RECONCILE_SECRET        the same value as xendit_settings.auth_secret (16+ characters)
 *   XENDIT_SECRET_KEY       xnd_development_… (test) or xnd_production_… (live)
 *   XENDIT_MODE             "test" or "live"; must match the key
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleReconcile(request, {
    env: {
      reconcileSecret: Deno.env.get("RECONCILE_SECRET"),
      secretKey: Deno.env.get("XENDIT_SECRET_KEY"),
      mode: Deno.env.get("XENDIT_MODE"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
