---
date: 2026-12-12
dev: Rendyll
agent: claude-code
branch: feat/F5.5-chat
features: [F5.5]
---

# In-errand chat

## Goal
Part 3 of `docs/superpowers/specs/2026-12-12-welcome-rider-tabs-chat-design.md`. Plan: `docs/superpowers/plans/2026-12-12-errand-chat.md`.

## Done
- Migration `20251212090000_errand_chat.sql` (on hosted 2026-12-12): `errand_messages`, `errand_message_reports`, private bucket `errand-chat`, six RPCs, push kind `message`, index `errands_rider_created_idx`. SQL tests `errand_chat.test.sql`; rows in `permission_matrix.test.sql`.
- `@norte/shared`: `errand-chat.ts` (when a chat is open, message check, quick replies, report reasons); `push.ts` routes `message` by the side in the push.
- `send-push`: text for `message`, never what was written.
- Mobile: `src/features/chat/` (list, thread, composer, photos, report), routes `/chat` (customer) and `/job-chat` (rider), both Messages tabs with an unread count, Message button on `ErrandTracker` and `ActiveJobCard`. `ChatProvider` sits in each side's layout.
- Admin: Reported messages on Errands; `/errands/[id]/chat` shows one chat, read only.
- Kit: `AppHeader compact` (one row); `Dialog` content scrolls and makes room for the keyboard.

## Decisions
- The chat also stays open while an errand is `disputed`.
- The customer sees "Your rider", not the rider's name.
- Quick replies fill the box and are sent only with Send; one with a blank can't be sent until it is filled in.
- An admin who took part in an errand can't read its chat as ops, and doesn't see its reports.

## Not done / loose ends
- Cancel by agreement (the rest of F5.5) is not built.
- Not tried on a phone; the admin screens have not been opened against a database.
- Leaving a chat drops a draft and any message that failed to send.
- Uploads are limited to the two people while the errand is open, but not counted; photos never sent stay in the bucket (same as `job-proofs`).

## Verification
- `pnpm typecheck` clean; `pnpm test` 896 (shared 564, mobile 308, web-admin 24); `pnpm test:functions` 33; `pnpm check:tests` OK; mobile lint 0 errors, 245 warnings (the cap); web-admin builds.
- `rls-reviewer` on the migration: no blocker; its index, lock and admin-in-errand points are fixed. SQL tests pass in CI.
- Browser prototype, customer at 375 × 812 and 360 × 640, rider at 375 × 812 and 440 × 956: send, quick reply, photo, live reply, Seen, unread counts, report, chat closing with the errand. Photos can't be shown in the prototype.
- Hosted 2026-12-12, after the developer's yes: all 24 SQL test files pass with the migration (rolled back), then `send-push` deployed and the migration applied.
- Nightly emulator run 48981158009 passed, the new chat steps included.
- Not seen: real Realtime, photo upload and push from the app.

## For Dev B
- `pin-report-review-control.tsx` is now `report-review-control.tsx` and takes the action to run.
- A new push kind for either side goes in `EITHER_SIDE_PUSH_KINDS` and must carry `side`; `pushAudience` can now return null.
- Never `select *` on `errand_message_reports` from the app: the review columns aren't granted.
