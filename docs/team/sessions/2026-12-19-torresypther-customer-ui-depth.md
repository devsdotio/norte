---
date: 2026-12-19
dev: Torresypther
agent: claude-code
branch: xyp-frontend
features: [F9.5, F7.3, F6.5]
---

# Customer UI/UX pass and softer depth tokens

## Goal
Run the tests, then audit the customer and rider sides for UI consistency: subtle 3D with softer
shadows, visual hierarchy, typography on the ramp, icons, and the UI/UX rules. The rider side already
had a full rules audit on 2026-12-16 (`docs/plans/2026-12-16-rider-ui-ux-audit.md`), so this pass
targets the customer side and the shared kit/tokens.

## Done (uncommitted on `xyp-frontend`)
- `packages/shared/src/brand/design-tokens.ts`: every **outer** (non-inset) layer of `uiDepth` is about
  30% fainter (e.g. `buttonAccent` coral glow 0.35 → 0.24, `headerBlue` 0.38 → 0.24, `header` 0.22 →
  0.14, `AMBIENT` 0.06 → 0.045). The inset bevels (`*_EDGE`, `pressed`, `well*`, `focus`) are
  unchanged, so the soft 3D still reads from the edges. New token `uiDepth.object` (paper object
  on a coloured hero).
- `apps/mobile/src/components/hero-artifacts.tsx`: four hand-written 0.45 shadows → `depth.object`.
- `apps/mobile/src/components/kit/KitButton.tsx`: new `danger` variant (`color.danger`,
  `depth.buttonDanger`, white text).
- `app/(customer)/sukis.tsx`: the hand-built red Remove `Pressable` → `KitButton variant="danger"`
  ("Remove <first name>", `loading`), stacked above a quiet "Keep" that is disabled while removing,
  like the kit `Dialog` actions. New `uiSheen.danger` for the danger fill (same light as coral).
- Type ramp, weight kept:
  - `BudgetRequestCard.tsx` title → `type.section` (was `title` forced to 17/22, same fix as rider job titles).
  - `SukiStrip.tsx` meta 12 → `caption`; Book text → `label` + bold.
  - `PickCard.tsx` unit 12 → `caption`.
  - `account.tsx` Edit → `type.label`.
  - `CustomerHomeView.tsx` quick chip → `caption` + bold.
  - `HomeHeaderMap.tsx` ready title → `body` + extrabold; live count / service label → `caption` +
    extrabold, line height 16 kept for the fixed pill/tile.
- `CustomerHomeView.tsx` quick chips (34 pt): `hitSlop={{ top: 5, bottom: 5 }}` for a 44 pt tall target;
  vertical only, because the chips sit 4 pt apart in one horizontal row.
- WORKBOARD claim added.

## Decisions
- Softening is done once in the shared tokens, so customer, rider **and web admin** (tailwind reads
  `uiDepth`) move together.
- Kept on purpose: store logo monogram (36 px), the 11 px hints in the Home map header (fixed window),
  the `StepProgress` inset tracks, the legacy `ui.tsx` auth kit (plan W4.1), concentric radii (both devs).
- Icons already pass: 37/37 `EmptyState` and every `Notice` carry one; rows without one are data rows.

## Not done / loose ends
- Not seen on screen: needs a look in the prototype or on a phone (shadows especially).
- An independent checker agent reviewed the diff (no planted-difference calibration run): 6 findings, none
  high. Fixed: Remove label, action layout, sheen name, overlapping chip targets. Accepted: softening is
  17–38% per layer rather than a flat 30%; the receipt slip's inset went 0.06 → 0.05. The checker rechecked
  the four fixes: all pass (not evaluated: anything that needs the app running).
- Not this task's: `BarangayPicker.tsx` still has five hand-written font sizes (legacy `ui.tsx`, plan W4.1).
- `origin/staging` is 58 commits ahead (PRs 62–81, migrations `20251219090000`–`20251226090000`);
  merging it conflicts in `ActiveJobCard.tsx`, `WORKBOARD.md`, and `tsconfig.tsbuildinfo` (keep deleted).

## Verification
- `pnpm typecheck` 3/3 pass; `pnpm test` 953 pass (shared 599, mobile 326, web-admin 28), before and
  after; mobile lint 0 errors / 245 warnings (at the ratchet); shared lint clean.

## For Rendyll
- `uiDepth` outer shadows are softer across all portals, web admin included; new `uiDepth.object` and
  `KitButton` `danger` are available. No rider feature files touched, no migrations.
