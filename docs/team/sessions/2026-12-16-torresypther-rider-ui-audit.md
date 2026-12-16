---
date: 2026-12-16
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F5.2, F5.5, F5.7, F6.5]
---

# Rider side UI/UX audit and palette fix

## Goal
Audit the rider screens against the brand palette (`packages/shared/src/brand/tokens.ts`) and for UX
problems (touch targets, states, contrast, kit use, outdoor readability); fix palette violations only.

## Done
- Findings, prioritized, with file:line and fixes: `docs/plans/2026-12-16-rider-ui-ux-audit.md`.
- `apps/mobile/src/features/map/map-html.ts`: the WebView map page now takes its colours from
  `@norte/shared` (`brandColors.sunsetCoral` for the old `#F26B4F`, `brandColors.graphiteNavy` for
  `#1f2a44`, `lightColors.muted` for the `#eef0f4` placeholder, `brandColors.white` for `#fff`). The
  rider-count badge text on coral is now `onBrandColor.sunsetCoral` (graphite), per the AA note in tokens.ts.
  The map is used by the rider `JobMap` and the customer Home rider map.
- `apps/mobile/src/features/chat/ChatBubble.tsx`: action row `minHeight: 44` → `TOUCH` (same value).

## Decisions
- Type-size overrides (19/24 job titles ×3, 14 px info lines) are reported, not changed: they are a
  consistent "card title" role and need a ramp decision for both sides.
- The map marker shadow (`rgba(0,0,0,.35)`) and the kit's graphite scrims stay: not palette colours.

## Not done / loose ends
- 8 UX findings unfixed (see the plan). Top two: job facts in 14 px muted grey on the job cards
  (`JobInfo`, `CustomerLine`), and "Pin was wrong?" / "Can't do this job?" sitting above the stage's
  main action in `ActiveJobCard`.
- Map pins not seen in the prototype (tiles don't load offline); the page HTML was checked instead.
- Committed as `8bd415b` and pushed to `origin/xyp-frontend` (2026-12-16).

## Verification
- `pnpm typecheck`: pass. `pnpm test`: 953 pass (shared 599, web-admin 28, mobile 326).
- `pnpm --filter @norte/mobile lint`: 0 errors, 245 warnings (at the ratchet, not over).
- Prototype (`mobile-web`, `/prototype/rider`, 375×812): offline home, incoming-job card, jobs tab on
  the palette; map iframe serves `#ECEBFA` / `#FF7A59` / `#12141F`, no old values.

## For Rendyll
- `ChatBubble.tsx` (F5.5) changed by one literal → `TOUCH`, no visual change.
- Suggestions in your files (not applied): move the release / pin-report buttons below the stage action
  in `ActiveJobCard` (F5.2); stack the cash and tip fields; `type.caption` instead of `type.micro` for
  chat day separators and list times; `color.textMuted` for the composer placeholder.
