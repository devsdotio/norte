# Rider side UI/UX audit — 2026-12-16

Torresypther with Claude Code, on `xyp-frontend` after the staging sync to PR 61.
Scope: `app/(rider)/**`, `src/features/rider/**`, and the shared pieces rider screens render
(`src/features/chat/**`, `src/features/map/map-html.ts`, `ProfileRetry`, the `components/kit`).
Palette source: `packages/shared/src/brand/tokens.ts` via `components/kit/theme.ts` (`color`).

## Palette: result

The rider screens are clean. Every rider file takes colour from the kit `color` theme: no hex, `rgb()`,
named colours or Tailwind/slate greys in `app/(rider)` or `src/features/rider`, and every action is a
`KitButton` (no raw `Pressable`/`TouchableOpacity`). Two places bypassed the tokens and are **fixed**
(token-only, no behaviour change):

| # | File | Was | Now |
|---|------|-----|-----|
| P1 | `src/features/map/map-html.ts` (the WebView map in the rider `JobMap`, and the customer Home rider map) | `#F26B4F` (an old coral, not Sunset Coral), `#1f2a44` (old navy), `#eef0f4` (plain grey placeholder), `#fff` ×5 | `brandColors.sunsetCoral`, `brandColors.graphiteNavy`, `lightColors.muted`, `brandColors.white`. The rider-count badge text on coral is now `onBrandColor.sunsetCoral` (graphite): white on coral fails AA (tokens.ts) |
| P2 | `src/features/chat/ChatBubble.tsx:214` | `minHeight: 44` | `minHeight: TOUCH` (same value, from the theme) |

Checked in the prototype (`mobile-web`, `/prototype/rider` at 375×812): offline home, the incoming-job
card and the jobs tab render on the palette; the map page now serves `#ECEBFA` / `#FF7A59` / `#12141F`
and none of the old values. Map tiles did not load offline, so the pins themselves were not seen.

Left as is: the map marker's `box-shadow: rgba(0,0,0,.35)` (a shadow, not a palette colour) and the kit's
own scrims in `Dialog`/`DateField`/`Feedback` (`rgba(18,20,31,…)` = Graphite Navy with alpha, kit-owned).

## UX findings, most important first

Owners: **R** = Rendyll (F5.2 release, F5.5 chat, F5.7 rider tabs, F6.5 budget), **T** = Torresypther.
None of these are fixed here: each changes what the rider sees beyond a token swap.

### High

1. **Key job facts are small grey text, hard to read outdoors.** `JobInfo.tsx:24-27` and
   `CustomerLine.tsx:40-45` set `type.caption` overridden to `fontSize: 14` in `color.textMuted`
   (#5F6377, ~5.9:1 on white: passes AA, but thin 14 px grey in sun glare). These lines carry the
   drop-off landmark, the budget/cap, the seller-paid note and "Est. collect at door ₱…" on both
   job cards. **Fix:** `type.body` (16) in `color.text` for the landmark and the collect amount;
   keep muted only for secondary lines. Owner: T/R (shared rider component).
2. **Exit actions sit above the stage's main action.** `ActiveJobCard.tsx:170-195`: "Pin was wrong?"
   and "Can't do this job?" (quiet buttons) come between the map and `StepProgress`, before the receipt
   / drop-off / advance action the rider needs every time. On a small phone the main button is pushed
   below the fold and the first tappable thing after the map is "give the job back". **Fix:** move the
   pin-report and release rows below the stage block (after the main `KitButton`). Owner: R (F5.2).

### Medium

3. **Off-ramp type sizes.** Job titles use `type.title` overridden to `fontSize: 19, lineHeight: 24`
   in three places (`ActiveJobCard.tsx:312-317`, `IncomingJobCard.tsx:122-127`,
   `RiderHomeView.tsx:210-215`); the ramp has 18 (`section`) and 22 (`title`). `CustomerLine.tsx:62`
   uses 12, `review.tsx:487` 14. It is consistent across rider cards, so it reads as a wanted "card
   title" role: **fix** by adding a ramp role in `uiType` (shared `design-tokens.ts`) or switching to
   `type.section`; decide once for both sides. Owner: T (tokens) + R (call sites).
4. **11 px text in chat.** Times, day separators and list timestamps use `type.micro` (11/14, bold,
   tracked) in `color.textMuted` (`ChatBubble.tsx:191-198`, `ChatList.tsx:218-221`,
   `ChatThread.tsx:194-197`). Fine as metadata, but the day chip and the list "when" are the only
   cue for how old a message is. **Fix:** `type.caption` for the day separator and list time.
   Owner: R (F5.5).
5. **Rider gate error screen is off-kit.** `app/(rider)/gate.tsx` renders `ProfileRetry`
   (`src/features/customer/ProfileRetry.tsx`), a full Graphite Navy screen built with raw
   `brandColors`/`graphiteColors` and the legacy `@/components/ui` Button, while every other rider
   screen is the light kit (`AppScreen`, `EmptyState`, `KitButton`). On-palette, but a different
   look at the moment something has failed. **Fix:** rebuild with `EmptyState` + `KitButton`
   (`variant="outline" icon="refresh"`, as `PastJobsList.tsx:61`). Shared with the customer gate.
   Owner: T.
6. **Cash and tip fields squeezed side by side.** `ActiveJobCard.tsx:255-281`: "Cash collected"
   (with an "Exact ₱…" quiet button under it) and "Tip (optional)" share one row at half width each.
   On a 360 dp phone the "Exact ₱1,234.00" label and the ₱ fields get tight, and this is done at the
   door, one-handed. **Fix:** stack the two fields, or keep the pair and move "Exact" to full width
   below. Owner: R.

### Low

7. **Map legend is colour-only.** `JobMap.tsx:40-43`: "Blue: store · Coral: drop-off" relies on
   colour to tell pins apart. Adequate with the text legend; an icon in each pin would help
   colour-blind riders. Owner: T (map).
8. **Chat composer placeholder** uses `color.textSubtle` (#858A9E, ~3.4:1 on white;
   `ChatComposer.tsx:145`). Acceptable for a placeholder under WCAG, but faint outdoors;
   `color.textMuted` would read better. Owner: R (F5.5).

## States checked (no problem found)

Loading, empty and error states are present and use the kit: `EmptyState`/`Notice` in
`RiderHomeView`, `RiderJobsView`, `PastJobsList` (with a "Try again"), `credit.tsx`, all onboarding
steps, `ChatList` and `ChatThread`. Touch targets: `KitButton` is ≥44 pt (54 default), chat icon
buttons use `TOUCH`.

## For Rendyll

P2 touched `ChatBubble.tsx` (F5.5): one literal → `TOUCH`, same value. Findings 2, 4, 6 and 8 are in
your files and are suggestions only; nothing else in your rider files was changed.
