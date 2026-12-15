# Rider rating after every delivered errand (F7.3, part 1) + errand tracker fixes

**Date:** 2026-12-14 · **Branch:** `xyp-frontend` (Dev B) · **Spec:** ADR-040,
`docs/superpowers/specs/2026-12-07-rewards-ratings-design.md` §4

> F7.3 sits under Dev A's "Rewards and ratings" claim on the WORKBOARD. Coordinate before
> building the backend part (steps 1–3).

## What the customer gets

After a delivered errand, the status card ends with **"How was your rider?"**:

1. Five large stars (44 pt targets, a word under the row: Poor · Fair · Okay · Good · Great). Haptics only on the
   outcome (sent / failed), per `lib/haptics.ts`.
2. Picking stars reveals a few one-tap tags that match the score
   (4–5: *On time, Friendly, Careful with items, Good updates*;
   1–3: *Late, Wrong items, Hard to reach, Rude*).
3. An optional note (280 characters, counter shown near the limit), "Only Norte ops sees your note".
4. **Submit rating**. Then the card turns into a quiet thank-you line with the stars given; no editing.
5. Window: 7 days after delivery. After that the card doesn't appear. Cancelled errands are never rated.
6. Activity: a delivered, unrated errand shows a **Rate rider** pill so it can be found later.
7. Rider picker: a rider with 5+ ratings shows **★ 4.8 (23)**; fewer shows nothing (blind, ADR-040).
8. The status card's last step shows a check once delivered (it stayed a "4" before).

Riders never see a single errand's rating or note, only their own average (later: Top rider badge).

## Backend (senior review: ADR-016 — writes only through an RPC)

Migration `20251214090000_errand_ratings.sql`:

- `public.errand_ratings` — `errand_id`, `rater_id`, `ratee_id`, `rater_role` (`customer` | `rider`),
  `stars smallint check 1..5`, `tags text[]` (≤ 4, from a fixed list), `comment text` (≤ 280),
  `created_at`. `unique (errand_id, rater_role)`. RLS on; **no** insert/update/delete policies.
  Select: the rater reads their own rows (so the app knows "already rated"); admins read all.
- `public.rate_errand(p_errand_id, p_stars, p_tags, p_comment)` SECURITY DEFINER, `search_path = ''`:
  caller is that errand's customer or rider; status `delivered`; within 7 days of the settlement;
  once per side (a repeat returns a clear error, not a crash); the ratee is the other party.
  Comment trimmed, blank → null. Execute granted to `authenticated` only.
- `public.rider_rating_summaries(p_rider_ids uuid[])` SECURITY DEFINER, stable: `avg`, `count` per
  rider, rows only where `count >= 5`. Used by the picker in one call (no N+1).
- Index `(ratee_id, rater_role)` for the averages; low ratings (≤ 2) listed for ops via an admin
  select (web-admin page is a follow-up).
- SQL test `supabase/tests/errand_ratings.test.sql`: stranger refused, not delivered refused,
  cancelled refused, out of window refused, twice refused, bad stars/tags refused, rater can't read
  the other side's rating of them, summary hidden under 5.

Shared (`@norte/shared`): `domain/ratings.ts` — tags per side, `ratingWord`, `tagsForStars`, `checkRating`,
`canRateErrand`, `isLowRating`, `ratingSummaryVisible`, `formatRatingAverage`; numbers in
`RATINGS = { windowDays: 7, minCountToShow: 5, lowAtOrBelow: 2, commentMaxChars: 280, maxTags: 4 }` (beside the rules,
like `ERRAND_CHAT`). `ratings.test.ts` reads the migration to check the tag codes and numbers match.

## Fixes in the same pass

- **Status card stepper overflows** (`StepProgress`, kit `Feedback.tsx`): every step had a different
  width (the last column sized to its label), so labels ran past the card on narrow phones. Every
  column now has the same width, the node is centred over its label, the connector runs node to
  node, labels centre and wrap to two lines instead of spilling.
- **Opening a pending request flashes the order form** (`request.tsx`): with `?errand=` the screen
  rendered the empty form until `fetchErrand` returned. While the errand loads the screen shows a
  "Loading your errand" state (no form, no Create bar); a failed load shows the error with Retry.

## Out of scope (follow-ups)

Rider → customer rating UI, Top rider badge, `errand_cancel_cases.rider_at_fault`, web-admin
low-ratings page, ops-set thresholds in Settings.

## Steps

1. Shared domain + config + tests.
2. Migration + SQL test (rls-reviewer before merge; `pnpm test:db:hosted` before `db push`).
3. `src/lib/ratings.ts` (+ prototype fake backend).
4. `RateRiderCard` in the tracker; Activity pill; picker average.
5. Stepper fix; form-flash fix.
6. `pnpm typecheck`, `pnpm test`, check in the browser (`mobile-web`), docs + WORKBOARD.
