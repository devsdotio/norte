import { handleSendPush } from "./push.ts";

/**
 * Push notifications → Expo push API (F5.6 part 2, ADR-032).
 *
 * Postgres calls this through pg_net (migration 20251211090000) with `Authorization: Bearer <secret>`,
 * the secret saved in public.push_settings. So the function runs with `verify_jwt = false` and checks
 * that secret itself. All logic lives in `push.ts` (tested with `pnpm test:functions`).
 *
 * Secrets (`npx supabase secrets set …` on hosted; `supabase/functions/.env` locally):
 *   PUSH_WEBHOOK_SECRET   the same value as push_settings.auth_secret (16+ characters)
 *   EXPO_ACCESS_TOKEN     optional, only if "Enhanced push security" is on for the Expo account
 *   PUSH_MODE             optional, "send" (default) or "log" (local stack only)
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleSendPush(request, {
    env: {
      secret: Deno.env.get("PUSH_WEBHOOK_SECRET"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
      expoAccessToken: Deno.env.get("EXPO_ACCESS_TOKEN"),
      mode: Deno.env.get("PUSH_MODE"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
