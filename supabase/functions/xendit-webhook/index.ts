import { handleWebhook } from "./webhook.ts";

/**
 * Xendit's payment notifications (F6.3). Xendit calls this with `x-callback-token`, not a user JWT
 * (`verify_jwt = false`); all logic lives in `webhook.ts` (tested with `pnpm test:functions`).
 *
 * Secrets (`npx supabase secrets set …` on hosted; `supabase/functions/.env` locally):
 *   XENDIT_WEBHOOK_TOKEN    the callback verification token from Xendit's dashboard
 *   XENDIT_SECRET_KEY       xnd_development_… (test) or xnd_production_… (live)
 *   XENDIT_MODE             "test" or "live"; must match the key
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleWebhook(request, {
    env: {
      webhookToken: Deno.env.get("XENDIT_WEBHOOK_TOKEN"),
      secretKey: Deno.env.get("XENDIT_SECRET_KEY"),
      mode: Deno.env.get("XENDIT_MODE"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
