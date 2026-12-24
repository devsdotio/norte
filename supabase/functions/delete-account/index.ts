import { handleDelete } from "./account.ts";

/**
 * Deletes the caller's own account (F1.15). The app calls this with the user's JWT (`verify_jwt = true`);
 * all logic lives in `account.ts` (tested with `pnpm test:functions`).
 * SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime; no secrets to set.
 */
Deno.serve((request) =>
  handleDelete(request, {
    env: {
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      anonKey: Deno.env.get("SUPABASE_ANON_KEY"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
