import { handlePurge } from "./purge.ts";

declare const EdgeRuntime: { waitUntil(work: Promise<unknown>): void };

/**
 * Order photo retention (F7.7). pg_cron calls this once a day through `photo_purge_dispatch()` with the
 * `photo_purge_settings` secret as a bearer, not a user JWT (`verify_jwt = false`); all logic lives in `purge.ts`
 * (tested with `pnpm test:functions`).
 *
 * Secret (`npx supabase secrets set …` on hosted; `supabase/functions/.env` locally):
 *   PURGE_SECRET   the same value as photo_purge_settings.auth_secret (16+ characters)
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handlePurge(request, {
    env: {
      purgeSecret: Deno.env.get("PURGE_SECRET"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    },
    fetch,
    log: (message) => console.log(message),
    // Answer cron at once (pg_net waits 10 s) and keep the worker alive until the purge is done.
    background: (work) => EdgeRuntime.waitUntil(work),
  })
);
