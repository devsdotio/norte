import { handleTopup } from "./topup.ts";

/**
 * Starts a rider's GCash top-up through Xendit (F6.3). The rider's app calls this with their JWT
 * (`verify_jwt = true`); all logic lives in `topup.ts` (tested with `pnpm test:functions`).
 *
 * Secrets (`npx supabase secrets set …` on hosted; `supabase/functions/.env` locally):
 *   XENDIT_SECRET_KEY       xnd_development_… (test) or xnd_production_… (live)
 *   XENDIT_MODE             "test" or "live"; must match the key
 *   TOPUP_RETURN_BASE_URL   the admin site's origin, e.g. https://admin.example.com (serves /pay/return)
 * SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleTopup(request, {
    env: {
      secretKey: Deno.env.get("XENDIT_SECRET_KEY"),
      mode: Deno.env.get("XENDIT_MODE"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      anonKey: Deno.env.get("SUPABASE_ANON_KEY"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
      returnBaseUrl: Deno.env.get("TOPUP_RETURN_BASE_URL"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
