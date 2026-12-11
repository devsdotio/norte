import { handleSendSms } from "./sms.ts";

/**
 * Supabase Auth "Send SMS" hook → Semaphore (F1.1, ADR-041).
 *
 * Auth calls this for every real sign-in code (never for test numbers). The call
 * is signed with the hook secret, so the function runs with `verify_jwt = false`
 * and checks the signature itself. All logic lives in `sms.ts` (tested with
 * `pnpm test:functions`).
 *
 * Secrets (`npx supabase secrets set …` on hosted; `supabase/functions/.env` locally):
 *   SEND_SMS_HOOK_SECRETS   the hook secret from Auth → Hooks ("v1,whsec_…")
 *   SEMAPHORE_API_KEY       Semaphore API key
 *   SEMAPHORE_SENDER_NAME   optional, an approved sender name
 *   SEMAPHORE_ROUTE         optional, "messages" (default, 1 credit) or "otp" (2 credits)
 *   SMS_HOOK_MODE           optional, "send" (default) or "log" (local stack only)
 */
Deno.serve((request) =>
  handleSendSms(request, {
    env: {
      hookSecret: Deno.env.get("SEND_SMS_HOOK_SECRETS"),
      mode: Deno.env.get("SMS_HOOK_MODE"),
      semaphoreApiKey: Deno.env.get("SEMAPHORE_API_KEY"),
      semaphoreSenderName: Deno.env.get("SEMAPHORE_SENDER_NAME"),
      semaphoreRoute: Deno.env.get("SEMAPHORE_ROUTE"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
    },
    fetch,
    now: () => Date.now(),
    log: (message) => console.log(message),
  })
);
