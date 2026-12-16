---
date: 2026-12-16
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F5.2, F5.5, F5.7, F6.5]
---

# Rider side UI/UX audit: palette, then the vault's UI/UX rules

## Goal
Pass 1: audit the rider screens against the brand palette (`packages/shared/src/brand/tokens.ts`) and
list UX problems; fix palette violations only. Pass 2 (developer's follow-up): audit every rider
component against the vault's UI/UX empirical rules (`Workflows/skills/ui-ux-empirical-rules.md`) and
fix what breaks them, keeping anything with a justified reason; visual and copy changes only.

## Done
Pass 1 (committed `8bd415b`, pushed):
- `apps/mobile/src/features/map/map-html.ts`: the WebView map takes its colours from `@norte/shared`
  (old coral `#F26B4F`, old navy `#1f2a44`, grey `#eef0f4`, `#fff` replaced); the rider-count badge
  text on coral is graphite (`onBrandColor.sunsetCoral`).
- `apps/mobile/src/features/chat/ChatBubble.tsx`: `minHeight: 44` → `TOUCH`.

Pass 2 (committed `3324b8d`, pushed), per-rule tables in `docs/plans/2026-12-16-rider-ui-ux-audit.md`:
- `src/features/rider/ActiveJobCard.tsx`: pin report and give-back moved after the stage's main
  button; cash and tip fields stacked; title `type.section`.
- `IncomingJobCard.tsx`, `RiderHomeView.tsx`: titles `type.section` (was `title` forced to 19/24).
- `JobInfo.tsx`, `CustomerLine.tsx`: job facts at `type.body` (16), `JobInfo` in `color.text`; suki pill
  `caption` (was 12).
- `src/features/customer/ProfileRetry.tsx`: rebuilt on the light kit (`EmptyState`, `KitButton`); same
  props and copy. Used by the rider gate and the customer launch.
- Chat: `ChatThread.tsx` day separator `caption`, first-load spinner → `EmptyState loading`;
  `ChatList.tsx` list time `caption`; `ChatComposer.tsx` placeholder `textMuted`.
- Copy: "Continue" → "Continue to profile" (`tier.tsx`) / "Continue to review" (`vehicle.tsx`),
  "Capture" → "Take photo", "Got it" → "See my status" (`review.tsx`), "Refresh" → "Send now"
  (`rider-account.tsx`); fallback errors in `jobs.tsx` (×3) and `rider-work.tsx` (×2) now say what to do.

Pass 3 (committed `3324b8d`, pushed; scope note from the developer's session): audited the rules that carry over to
RN (static-first loading, concentric radii, shared modal padding, row heights, nowrap pills, emoji
glyphs, 8 px target spacing, thumb reach) and marked the Inertia/Tailwind/table rules N/A.
- `kit/Feedback.tsx` `StatusPill` and the suki pill (`CustomerLine.tsx`): `numberOfLines={1}`.
- `ActiveJobCard.tsx`: 8 pt gap between "Cash collected" and "Exact ₱…" (they touched).

## Decisions
- Keeps, with reasons, in the plan: no optimistic accept/advance (ADR-016, money and trust through
  RPCs); 11 px `micro` stays for bubble times and the unread badge (platform badge convention); the map
  legend stays colour + words (pin shapes would change the shared marker); `review.tsx` header copy
  stays 14/20; the coral countdown pill beside Accept is status, not a second action.
- Pass 3 keeps: concentric radii (Card 24/16 and Dialog 32/20 hold 18-radius buttons) is a kit-wide
  change for both devs; home's main action sits in the upper half (bottom edge is the floating tab bar,
  Rendyll's F5.7), suggestion only.
- Job titles go to `type.section` (18/24, same weight) instead of adding a 19 pt ramp role.

## Not done / loose ends
- Passes 2 and 3 committed together as `3324b8d` and pushed to `origin/xyp-frontend`.
- Needs both devs: the kit's radius scale vs card/dialog padding (concentric radii).
- Not seen on screen: the give-back button (prototype doesn't pass `release`), the stacked cash/tip
  fields (the web prototype can't take the receipt photo), `ProfileRetry` (not reachable in the prototype).
- No testing with real riders; the pilot phone checks in `docs/PILOT_CHECKLIST.md` cover that.

## Verification
- `pnpm typecheck` pass; `pnpm test` 953 pass (shared 599, web-admin 28, mobile 326); mobile lint
  0 errors, 245 warnings (at the ratchet), after each pass.
- Prototype (`mobile-web`, 375×812): pass 1 home, incoming card, jobs tab and the map page colours;
  pass 2 accepted a pick on `/prototype/jobs` and checked the active-job card (18 pt title, 16 px graphite
  facts, tracker, "Start shopping", then "Pin was wrong?").
- Maestro flows still match: no tapped label was renamed.
- Pass 3: typecheck, 953 tests, lint 245 again; not rechecked in the prototype.

## For Rendyll
- Pass 1: `ChatBubble.tsx` one literal → `TOUCH`, no visual change.
- Pass 2, visual or copy only, in your files: `ActiveJobCard.tsx` (exits below the stage button, stacked
  cash/tip, title size), `IncomingJobCard.tsx` and `RiderHomeView.tsx` (title size), `jobs.tsx` and
  `rider-work.tsx` (fallback error copy), `ChatThread.tsx`, `ChatList.tsx`, `ChatComposer.tsx`
  (caption times, loading state, placeholder colour); pass 3: the cash/Exact gap and one-line `StatusPill`.
  Full list in the plan's "For Rendyll".
