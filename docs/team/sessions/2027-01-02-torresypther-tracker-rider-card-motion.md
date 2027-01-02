---
date: 2027-01-02
dev: torresypther
agent: claude-code
branch: xyp/tracker-rider-card-motion
features: [F2.6, F5.3, F5.6, F7.3]
---

# Errand tracker: rider distance, rider card, and motion across the app

## Goal
Show how far the rider is and who they are, and bring over the motion of a food delivery demo
(facebook.com/reel/1800081915460012) where Norte did not have it yet.

## Done
- `riderDistanceLabel` in `rider-tracking-core.ts`: to the drop-off while on the way, to the store or pickup before that.
- `RiderCard.tsx`: name, rating (`rider_rating_summaries`, only from 5 ratings) and a round chat button with the unread
  count. It replaces the name line in the blue card and the wide "Message your rider" button below the prices.
- `useRiderPosition` is called once in `ErrandTracker.tsx` and passed to `RiderLiveMap.tsx`: still one poll per 15 s.
- Kit: `Crossfade` (status, drawing, distance); `StepProgress` check pops in, and `live` adds a breathing ring to the
  current step (tracker and Activity cards). Map, rider card and door card rise in with the existing `FadeIn`.
- Order button amount: `orderButtonAmount` in `order-steps.ts`. "Est. ₱915" while the receipt can change it, "from ₱915"
  (items included, before it was only the delivery fee) when the rider picks the store, a plain amount when it is fixed.
- Motion across the app, from the same demo, mostly in the kit so every screen gets it:
  - `motion.tsx`: `useGlide`, `usePresence` + `Held` (leave animated, content kept until gone), `Pop`, `FadeImage`.
  - `Sheet.tsx`: new `SheetFrame`, the dim fades in place while the sheet slides up and down; `ReceiptSheet.tsx` uses it.
  - `Dialog` and `Toast` fade out; the `Segmented` highlight and the tab bar pill slide; unread counts pop; checkbox check pops.
  - `KitButton`: the label fades to the spinner without the button changing width; new words fade in (digits don't count).
  - Staggered cards: Activity, Home stores, rider list. Photos fade in once loaded. The "riders nearby" count fades.
  - `Confetti.tsx`, shared with `WelcomeGift.tsx`: one burst when the errand turns delivered while the tracker is open.
- No migration, no Edge Function, no new env variable.

## Decisions
- The distance is a straight line, so it says "About", is rounded to 50 m and never shown as minutes.
- It hides when the last fix is over 90 s old or the last ask failed (a rider standing still sends about once a minute).
- Left out from the demo: items flying to the bag (no bag here), step lines that fill with time (would be made up),
  cards closing by height (needs layout animation off the native driver), rotating search hints (no search box on Home),
  cards coming in again on every tab visit.
- `Dialog` closes at once on iOS: a second modal can't open there while the first is still up.

## Not done / loose ends
- Not tried on a phone. Seen in a browser with a prototype errand, 375 px wide, normal and reduced motion.
- App-wide motion: seen in a browser at 360 px on every screen it touches, in the prototype: tabs, Services, welcome gift,
  order, rider list, tracker to delivered, chat photo, Activity with orders, rider receipt. Delivery and receipt also with
  reduced motion. The prototype has no live updates, no Activity orders and no loadable photos, so the test browser added them.
- Found there and fixed: a sent chat photo faded in twice; an old two-line status sat on the address for a moment; the receipt
  sheet vanished after the swipe instead of sliding away (`ReceiptSheet` now sits outside the shopping step in `ActiveJobCard`).
- Chat still shows the grey placeholder briefly when a photo finishes sending, while its private link loads (as before).
- No call button: the customer is not given the rider's number.

## Verification
- `pnpm --filter @norte/mobile typecheck`, `lint` (0 errors, 232 of 245 warnings), `test` (675 pass, 7 new).
- All tests: shared 794, admin 239, mobile 675. `check:tests` OK. `bundle:check` (Android) OK.
- Admin typecheck needs `npx next typegen` once in a fresh worktree (`next-env.d.ts` is git-ignored); passes after it.

## For Rendyll
- Built on #193; merge that one first.
