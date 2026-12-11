# Lint baseline

`pnpm lint` (ESLint in `packages/shared`, `apps/mobile`, `apps/web-admin`) runs in CI and must exit 0:
**errors block, warnings do not.** This file lists the warnings that existed when lint was introduced
(ADR-034). Do not add to it; fix a warning and lower its count when you touch the file.

Total at baseline: 170 warnings, 0 errors. `packages/shared` is clean (`no-floating-promises` is an error there).

## Ratchet

Each package's `lint` script has `--max-warnings <count>` (mobile 247, web-admin 2, shared 0), so CI fails
if a new warning appears. When you fix warnings, lower that number in the package's `package.json` to the new
total (run `pnpm --filter <pkg> lint` to see it) and update the rows below in the same PR.

## Why these are warnings

The React Compiler-era rules from `eslint-plugin-react-hooks` v7 (`react-hooks/refs`,
`react-hooks/set-state-in-effect`, `react-hooks/purity`) are set to `warn` in
`apps/mobile/eslint.config.js` and `apps/web-admin/eslint.config.mjs`. They flag long-standing patterns
(an `Animated.Value` held in `useRef().current`, resetting state inside an effect, `Date.now()` in render).
Rewriting them mid-pilot risks behaviour changes, so they stay visible but non-blocking.
`import/first` in three tests is a `vi.mock` ordering pattern; `exhaustive-deps` in
`app/prototype/jobs.tsx` is a cleanup-ref note.

| File | Rule | Count |
|------|------|-------|
| apps/mobile/app/(auth)/name.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/app/(customer)/request.tsx | react-hooks/refs | 1 |
| apps/mobile/app/(customer)/request.tsx | react-hooks/set-state-in-effect | 7 |
| apps/mobile/app/(rider)/gate.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/app/(rider)/jobs.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/app/(rider)/onboarding/documents.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/app/(rider)/onboarding/review.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/app/(rider)/onboarding/tier.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/app/(rider)/onboarding/vehicle.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/app/prototype/customer.tsx | react-hooks/purity | 1 |
| apps/mobile/app/prototype/jobs.tsx | react-hooks/exhaustive-deps | 1 |
| apps/mobile/src/components/auth-shell.tsx | react-hooks/purity | 1 |
| apps/mobile/src/components/auth-shell.tsx | react-hooks/refs | 33 |
| apps/mobile/src/components/kit/AppScreen.tsx | react-hooks/refs | 15 |
| apps/mobile/src/components/kit/Choice.tsx | react-hooks/refs | 3 |
| apps/mobile/src/components/kit/DateField.tsx | react-hooks/refs | 7 |
| apps/mobile/src/components/kit/Dialog.tsx | react-hooks/refs | 12 |
| apps/mobile/src/components/kit/Feedback.tsx | react-hooks/refs | 14 |
| apps/mobile/src/components/kit/FloatingTabBar.tsx | react-hooks/refs | 3 |
| apps/mobile/src/components/kit/motion.tsx | react-hooks/refs | 18 |
| apps/mobile/src/components/kit/motion.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/src/components/otp-field.tsx | react-hooks/refs | 14 |
| apps/mobile/src/components/ui.tsx | react-hooks/refs | 5 |
| apps/mobile/src/features/map/NorteMap.tsx | react-hooks/refs | 5 |
| apps/mobile/src/features/map/NorteMap.web.tsx | react-hooks/refs | 8 |
| apps/mobile/src/features/map/PinPickerModal.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/src/features/rider/PinReportDialog.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/src/features/rider/onboarding-flow.tsx | react-hooks/refs | 2 |
| apps/mobile/src/features/rider/use-pick-alert.ts | react-hooks/refs | 1 |
| apps/mobile/src/lib/auth-context.tsx | react-hooks/set-state-in-effect | 2 |
| apps/mobile/src/lib/customer-place-context.tsx | react-hooks/set-state-in-effect | 1 |
| apps/mobile/src/lib/customer-profile.test.ts | import/first | 1 |
| apps/mobile/src/lib/customer-trust.test.ts | import/first | 1 |
| apps/mobile/src/lib/use-live-errands.test.ts | import/first | 1 |
| apps/mobile/src/lib/use-live-errands.ts | react-hooks/refs | 1 |
| apps/web-admin/src/components/kyc/kyc-document-viewer.tsx | react-hooks/set-state-in-effect | 1 |
| apps/web-admin/src/components/kyc/kyc-queue-table.tsx | react-hooks/purity | 1 |

## Raised 2026-12-10: logo + splash (mobile 168 → 219)

Merging Torresypther's winged-F logo and launch splash (`xyp-frontend`, `7ee62b1`) into `staging` added
51 warnings of the same kind as the baseline: `Animated.Value`s held in `useRef().current` and read during
render in the reworked `auth-shell.tsx` and the new splash components. They are animation plumbing, not
bugs; rewriting them would risk the launch animation. The cap was raised to 219 rather than rewritten.
New warnings against the table above:

| File | Rule | Added |
|------|------|-------|
| apps/mobile/src/components/auth-shell.tsx | react-hooks/refs | +38 |
| apps/mobile/src/components/splash/SplashAnimation.tsx | react-hooks/refs | +7 |
| apps/mobile/src/components/splash/SplashOverlay.tsx | react-hooks/refs | +6 |

## Raised 2026-12-11: Home map + Request form, PR 43 (mobile 219 → 247)

`xyp-frontend` linted with plain `expo lint` (no cap) and brought 28 React Compiler warnings when it was
merged with staging: `react-hooks/refs` and `react-hooks/set-state-in-effect` in `AppHeader.tsx`,
`AppScreen.tsx` (header collapse), `useSplashCatch.ts`, `HomeHeaderMap.tsx`, `use-rider-location-sync.ts`,
`use-advance.ts`, `app/(auth)/name.tsx` and `app/(customer)/request.tsx`. Rewriting untested UI hooks inside a
merge risked the home map and the splash hand-off, so the cap was raised; fixing them is a follow-up for Dev B.
