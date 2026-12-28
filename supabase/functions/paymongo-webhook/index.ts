import { handleWebhook } from "./webhook.ts";

/**
 * PayMongo's webhook (F6.3, ADR-066): `checkout_session.payment.paid`. Called by PayMongo with a signature, not a
 * user JWT (`verify_jwt = false`); all logic lives in `webhook.ts` (tested with `pnpm test:functions`).
 *
 * Register in PayMongo (Developers → Webhooks, or POST /v1/webhooks) for the event `checkout_session.payment.paid`:
 *   https://<project-ref>.supabase.co/functions/v1/paymongo-webhook
 *
 * Secrets (`npx supabase secrets set …`):
 *   PAYMONGO_WEBHOOK_SECRET  the webhook's secret key (whsk_…), shown when the webhook is created
 *   PAYMONGO_SECRET_KEY      sk_test_… or sk_live_…, to fetch the checkout session
 *   PAYMONGO_MODE            "test" or "live"; picks the signature part checked (te / li) and must match the key
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by the Edge runtime.
 */
Deno.serve((request) =>
  handleWebhook(request, {
    env: {
      webhookSecret: Deno.env.get("PAYMONGO_WEBHOOK_SECRET"),
      secretKey: Deno.env.get("PAYMONGO_SECRET_KEY"),
      mode: Deno.env.get("PAYMONGO_MODE"),
      supabaseUrl: Deno.env.get("SUPABASE_URL"),
      serviceRoleKey: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
    },
    fetch,
    log: (message) => console.log(message),
  })
);
