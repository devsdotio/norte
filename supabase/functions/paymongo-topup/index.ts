import { handleTopup } from "./topup.ts";

/**
 * Starts a rider's online top-up through a PayMongo Checkout Session (F6.3, ADR-066). The rider's app calls this
 * with their JWT (`verify_jwt = true`); all logic lives in `topup.ts` (tested with `pnpm test:functions`).
 *
 * Secrets (`npx supabase secrets set …` on hosted; `supabase/functions/.env` locally):
 *   PAYMONGO_SECRET_KEY     sk_test_… (test) or sk_live_… (live)
 *   PAYMONGO_MODE           "test" or "live"; must match the key
 *   TOPUP_RETURN_BASE_URL   the admin site's origin, e.g. https://norte-express.vercel.app (serves /pay/return)
 * SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleTopup(request, {
    env: {
      secretKey: Deno.env.get("PAYMONGO_SECRET_KEY"),
      mode: Deno.env.get("PAYMONGO_MODE"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      anonKey: Deno.env.get("SUPABASE_ANON_KEY"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
      returnBaseUrl: Deno.env.get("TOPUP_RETURN_BASE_URL"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
