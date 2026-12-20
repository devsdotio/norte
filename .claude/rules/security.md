---
paths:
  - "supabase/functions/**/*.ts"
  - "apps/web-admin/src/app/api/**/*.ts"
  - "apps/web-admin/src/app/login/**/*"
  - "apps/web-admin/src/lib/supabase/**/*.ts"
  - "apps/web-admin/src/lib/{safe-redirect,admin/session}.ts"
  - "apps/web-admin/src/middleware.ts"
  - "apps/mobile/{app.config.ts,eas.json}"
  - "apps/mobile/src/lib/{supabase,auth-context,kyc-upload,encrypted-storage,app-lock*,biometrics,push-registration}.{ts,tsx}"
---

# Security (secrets, auth, webhooks, personal data)

Details: ADR-016/017/018 in `docs/DECISIONS.md`, `docs/COMPLIANCE.md`.

- Service-role key: web-admin server code (`import "server-only"`) and Edge Functions only. The app
  holds the anon key; anything in `app.config.ts` `extra` ships to every phone.
- Webhooks (`send-sms` Auth hook, `send-push` pg_net call, both `verify_jwt = false`) check their
  signature / secret first, constant-time.
- KYC images go through the `kyc-upload` function (re-encoded, EXIF/GPS stripped), never straight to Storage.
- Redirects after login go through `lib/safe-redirect.ts`.
- Never log phones, locations, KYC files, tokens or secrets.
