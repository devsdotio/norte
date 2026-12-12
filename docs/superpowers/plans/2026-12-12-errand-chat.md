# In-errand chat (F5.5) Implementation Plan

> Executed inline (superpowers:executing-plans).

**Goal:** Customer and rider message each other during an errand, with photos, push, reports, and a read-only view for ops.

**Spec:** `docs/superpowers/specs/2026-12-12-welcome-rider-tabs-chat-design.md` (Part 3), ADR-038.

**Architecture:** One migration holds the tables, RPCs, bucket and Realtime publication. Rules shared by the app and admin live in `@norte/shared`. One chat feature folder serves both sides; each side has its own route.

## Global constraints

- Open while `confirmed`, `purchasing`, `picking_up`, `in_transit` or `disputed`; read-only after `delivered` / `cancelled`.
- Text 1–1,000 characters; pages of 30; 20 messages a minute per sender; camera photos only, private bucket.
- Writes only through RPCs. Phone numbers never shown. Push text never contains the message.
- **Nothing is applied to the hosted project in this plan.** SQL tests run on CI's local stack.

## Decisions the spec left open

| Decision | Why |
|---|---|
| Each message stores its `recipient_id` | RLS, unread counts and the Realtime filter need no join |
| The app makes a `client_id` per message; a repeat returns the first row | A retry after a lost reply must not send twice |
| `errand_threads(side)` returns the list in one call | Last message, unread and the customer's name without a query per errand |
| At most one push a minute per thread while its messages are unread | Ten quick lines should not ring ten times |
| A second Realtime channel (by recipient) only while a thread is open | Keeps the unread badge live; idle customers still hold no channel |
| Customers see "Your rider", not a name | Nothing in the app shows a rider's name to customers today |
| Routes `/chat` (customer) and `/job-chat` (rider) | Two screens on one URL would open the wrong side |

## Tasks

1. **Database** — `supabase/migrations/20251212090000_errand_chat.sql`; `supabase/tests/errand_chat.test.sql`; rows in `permission_matrix.test.sql`.
2. **Shared** — `packages/shared/src/domain/errand-chat.ts` + test: `isChatOpen`, `checkMessage`, `quickReplies(side)`, report reasons. `push.ts`: kind `message`, side from the push's data, no banner for the thread on screen. `send-push` text.
3. **Mobile data** — `src/lib/errand-chat.ts` (RPCs, photos), `src/features/chat/chat-state.ts` + test (merge server and unsent messages), practice backend.
4. **Mobile screens** — `src/features/chat/` (thread list, thread, composer, report), both Messages tabs, both routes, badges, Message buttons on the tracker and job card, tapped push.
5. **Admin** — reported messages on Errands; read-only thread at `/errands/[id]/chat`.
6. **Flows and docs**, then every check, `rls-reviewer`, PR.

## Review focus

- A send whose reply is lost, then retried → one message.
- The errand is delivered while a message is being typed → clear "chat is closed", text not lost.
- A message arrives while the thread is open → no banner, marked read; app in the background → still unread.
- One account that is both a customer and a rider → each side lists only its own threads.
- A rider who declined, or any outsider → sees nothing, sends nothing, opens no photo.
