---
paths:
  - "apps/mobile/src/lib/{use-live-*,rider-location,use-rider-location-sync,rider-presence,nearby-riders,use-rider-area,use-now}.ts"
  - "apps/mobile/src/features/map/**/*"
  - "supabase/functions/send-push/**/*"
---

# Realtime, GPS, polling, push

Canonical: `docs/SCALABILITY.md` (hot-path budgets, Realtime strategy).

- One Realtime channel per screen, removed on unmount. Non-critical screens poll or pull-to-refresh.
- Every interval, location watcher and subscription has a cleanup, and pauses in the background
  unless the rider is on a job.
- Send GPS only as often as the screen needs. Don't cache rider position or float (stale float is a payment risk).
- Push: claim queue rows before sending so two runs don't send twice.
