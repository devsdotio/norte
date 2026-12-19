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

## Done (committed `dd8e065` on `xyp-frontend`, not pushed)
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

## Done after the commit (uncommitted): rider incoming job card + calmer rider palette
Asked from a screenshot of the incoming job card (half-drawn map, colour-only legend, two corals).
The developer chose "same brand, calmer use": coral only for each rider screen's one main action.
- `src/features/map/map-html.ts`: the page sends a new `{ type: "drawn" }` once the view is idle after
  `setPins` (`map.once("idle")` + `triggerRepaint`); `parseMapMessage` accepts it (test in `map-html.test.ts`).
- `NorteMap.tsx` / `NorteMap.web.tsx`: a "Loading map…" cover (`MapLoading` in `MapFallback.tsx`) until
  `drawn`, lifted after `MAP_DRAWN_TIMEOUT_MS` (8 s) anyway; customer maps get it too. The half-drawn map in
  the screenshot was tiles still loading; it could not be reproduced once loaded (Playwright, 390 and 402 px).
- `IncomingJobCard.tsx`: countdown pill `muted` until the last minute (then `danger`); map 120 → 150 pt
  (same as the active job card).
- `JobMap.tsx`: legend is pin icons in the pin colours plus words ("Store", "Drop-off", "Any nearby store",
  "… store to drop-off") instead of "Coral: drop-off · any nearby store".
- Rider registration: "Capture"/"Take photo"/"Selfie" pills and upload spinners coral → blue
  (`documents.tsx`, `vehicle.tsx`); rider account switch track coral → blue (`rider-account.tsx`), and the app-lock switch on both sides.
- Kept coral: main actions, the suki heart/pill, registration icon tiles (`ListRow iconTone` has no blue).
- Checked in the web prototype with headless Chromium (`/prototype/jobs`, tiles delayed to see the cover).
  typecheck pass; 954 tests (mobile 327); lint 245. An independent checker reviewed it; fixed from its report: the app-lock switch
  (`AppLockSettings.tsx`, both sides) is blue too, so rider Account doesn't show a blue and a coral switch;
  an auto-reload after a map error now resets `ready`/`drawn` (also fixes pins going to the old page, a
  bug from before); the cover's 12 s fallback counts from each page load, so a page that hangs before
  "ready" can't keep it up.

## Third batch (uncommitted after `1434d9d`): blue pinned rider headers, map Home, one job at a time
Developer's calls (asked in session): rider headers Electric Blue; headers pinned as a compact bar on **rider
screens only**; rider Home as a map (driver-app pattern); offer card keeps its layout.
- Kit: `AppScreen` `pinHeader` (reuses the collapsing header; content ends `TAB_BAR_CLEARANCE` above the tab bar);
  `AppHeader` keeps Back + title in place while the rest slides under, children fade, reports its pinned height
  (`useHeaderPin`); customer Home's map header unchanged. `StatTile tone="blue"` (white tile, accent blue).
  `withAlpha()` in `kit/theme.ts` (customer `HomeHeaderMap` scrims use it).
- Rider Jobs, Account, Commission credit, Messages (`ChatList`, both sides now blue): blue header, `pinHeader` on rider.
- Rider Home (`RiderHomeView.tsx`, new `RiderHomeMap.tsx`): map of the rider's area in the header, "Today" pill,
  big round GO / fix button or a waiting ring in the middle, status chip in the logo row, "This week" below;
  pinned logo row (`headerPinnedHeight` 72). The plain offline card is gone (GO is on the map).
- One job at a time: the DB already allows one open errand per rider, pending picks included
  (`errands_one_active_per_rider_idx`, `customer_select_rider`). The prototype's 2 picks can't happen live. UI now
  matches: `IncomingJobCard busy` turns Accept off with a reason while a job is in progress; Jobs lists
  "In progress" above "New" and the active job's button is the coral one.
- Map: the web iframe is pinned to its box's edges (the "quarter map" in the developer's browser; not reproduced
  here), and the page redraws on resize and pixel-ratio change.
- Checks: typecheck pass, 954 tests, lint 245; seen in the prototype with headless Chromium (Home map, Jobs scrolled
  with pinned bar, Accept blocked after accepting). An independent checker was reviewing at handoff.

## Fourth batch (committed `86838bd`, not pushed): checker fixes, status chip, pills
- Checker fixes: `homeState` now shows the job in hand before a new pick (one job at a time; test renamed and
  logged in `docs/team/TEST_CHANGES.md`); Maestro `rider-accept.yaml` skips Accept when "Finish your current job…"
  shows (logged); collapsing headers (rider Home too) get the tab-bar clearance; "You're on a job" uses a still
  bicycle ring; GO glyph size is a named constant; the pixel-ratio watcher falls back to `addListener`.
- Logo-row chip (`AppHeader` `titleInBrandRow`, shared with customer Home's place chip): a 32 pt round icon
  (`eyebrowIconTone` info/success/muted) instead of an 11 pt eyebrow icon, more padding, micro + label type.
  Rider: power (offline, muted) / radio (online, green).
- `StatusPill`: soft `success`/`info`/`warning` tones (from `uiTone`) and `size="lg"`. Incoming job card: fee as a
  large green pill; budget, who fronts the money and the new-customer cap as pills.
- typecheck pass; 955 tests (mobile 328); lint 245; all 1827 existing tests in place; seen in the prototype.

## Fifth batch (uncommitted after `86838bd`): accept hand-off, decline reason, pills, header, segmented switch
- Accepting on Home "did nothing" was the **prototype only**: `app/prototype/rider.tsx` wired Accept to navigation and
  the Jobs prototype restarted its own samples. Live `rider-work.accept` was fine. Prototype Home now accepts in place
  and "Open job" passes `?accepted=<id>`; Jobs starts with it in progress (`src/prototype/accepted.ts` + test).
- **Decline reason (F2.3), new migration `20251227090000_rider_decline_reason.sql` — NOT on hosted yet:**
  `rider_decline_errand(errand, reason)` (required, trimmed, 1–200) writes `errand_rider_declines` (RLS: rider reads own,
  customer never, service_role for admin); the one-argument version stays for older builds. The RLS reviewer caught that
  `errand_status_events.note` is readable by the customer, so the reason is not stored there. Shared
  `domain/rider-decline.ts` (+ tests, suggestions); `DeclineJobDialog` (suggestion pills fill a text field, red
  "Decline request"), opened by `rider-work.decline` and both prototypes. SQL test `rider_decline_reason.test.sql`
  written, **not run**: `test:db:hosted` needs the developer's yes for the production project; no Docker here.
- Active job card: earnings price pill beside the status, "Collect ~₱…" and the new-customer cap as pills.
- Headers: `HeaderChip` extracted (logo-row chip); Jobs and Commission credit use the compact one-row header; Jobs and
  Account show `RiderStatusChip` (Status · Online/Offline) top right.
- Jobs: Current/Past is a full-width `Segmented` (new kit piece) with the Current count.
- typecheck pass; 962 tests (shared 603, mobile 331); lint 245; all 1827 existing tests in place; seen in the prototype.

## Sixth batch (uncommitted): filter, GO_BACK, stat tiles, job disc, palette audit, looping animations, quiet map

- **Coral active filter**: `Segmented` active segment is coral with graphite label and count badge (asked for orange).
- **GO_BACK warning** ("not handled by any navigator"): screens opened with no history (web reload, deep link) called
  `router.back()`. New `src/lib/go-back.ts` `goBack(fallback)` (+2 tests) replaces back in `(auth)/verify.tsx`,
  `(customer)/request.tsx`, `(customer)/sukis.tsx`, `prototype/jobs.tsx`. Unused `router` imports removed.
- **Stat tiles**: `StatTile` takes an `icon`: 28 pt round badge beside the label (infoSoft/blue on white tiles,
  coral with graphite icon when `accent`). Used on Jobs (bell, bicycle), rider account (cash, card), credit (wallet, lock).
- **Job in hand on Home**: `WaitingRing tone="coral"`: coral disc with graphite bike, speed lines streaming behind
  it and small road bumps, white pulse ring around the disc. First try (rocking bike) was rejected as awkward.
- **Looping animations froze on web** (root cause): `Animated.loop` with `useNativeDriver: true` plays one pass on
  react-native-web and stops on its last frame. Measured with Playwright (computed transforms unchanged over time),
  fixed by `LOOP_NATIVE_DRIVER = Platform.OS !== "web"` in `kit/motion.tsx`, used by all 4 loops (usePulse, chat
  sending pulse, customer HomeHeaderMap pulse, rider WaitingRing + speed lines). Phones keep the native driver.
- **Palette audit**: Sunset Coral `#FF7A59` is 2.6:1 on white (fine as a fill under graphite, 7.2:1; too weak as
  text or a spinner); Electric Blue `#3760F8` is 5.0:1. Fixed: DateField "Done" coral text → blue; loading spinners
  and pull-to-refresh coral → blue (EmptyState, AppScreen, ChatThread, DeliverySection), so loading is blue on both
  sides; dialog/date-sheet scrims → new `color.scrim` (were two literals, 0.5 and 0.45). Reported, not changed:
  "selected" has three colours (Chip blue, Segmented coral by request, OptionCard graphite/blue rim); legacy
  `auth-shell.tsx`, `ui.tsx`, `otp-field.tsx` and `hero-artifacts.tsx` still write `brandColors` and rgba literals,
  including a hand-written coral focus ring; coral heart/star icons are decorative beside text, so left.
- **Overlap on rider Home when the map fails**: the full "Map didn't load" panel sat under the online ring.
  `NorteMap` gets `quiet` (both builds): no loading cover, no error panel, retries alone every
  `MAP_QUIET_RETRY_MS` (20 s). Rider Home's backdrop map uses it; job maps keep the panel. Checked with map
  requests blocked in Playwright.
- Checks: typecheck 3/3, tests 964 (shared 603, web-admin 28, mobile 333), mobile lint 0 errors / 244 warnings
  (ratchet 245), `check:tests` OK 1827.

- Committed as `77ab134` (not pushed). Hosted SQL test of the decline reason, rolled back:
  `rider_decline_reason.test.sql` 18/18 ok (2026-12-20). The full SQL suite with the migration was not run.

## Staging merge (2026-12-20)

- Merged `origin/staging` (60 commits: PRs to F7.4 support contact, Padeliver parcel cases, audit fixes) into `xyp-frontend`.
- Conflicts and how they were settled:
  - `ActiveJobCard.tsx`: kept the pills and the exits moved below the stage's main action (this branch); took staging's
    `CashAtDoor` component (unknown receipt total notice, no tip field) and its compact `ContactNorte` under "Problem
    with this job?"; re-applied the gap between "Cash collected" and "Exact" inside `CashAtDoor`.
  - `(customer)/(tabs)/account.tsx`: both imports (`type` for the ramp, staging's `OnHoldNotice`).
  - `kit/index.ts`: both exports (`Segmented`, staging's `SwipeButton`).
  - `apps/web-admin/tsconfig.tsbuildinfo`: kept deleted (git-ignored build output).
  - `DATABASE.md`, `TEST_CHANGES.md`, `WORKBOARD.md`: both sides kept.
- After the merge: typecheck 3/3, tests 1075 (shared 657, mobile 390, web-admin 28), mobile lint 0 errors / 243
  warnings, `check:tests` OK. Migration `20251227090000` still sorts after staging's head `20251226090000`.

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
- Web prototype started (`npx expo start --web` in `apps/mobile`, port 8081) and the bundle builds
  (1287 modules); the rider screens were not looked at by the agent.
- `pnpm typecheck` 3/3 pass; `pnpm test` 953 pass (shared 599, mobile 326, web-admin 28), before and
  after; mobile lint 0 errors / 245 warnings (at the ratchet); shared lint clean.

## For Rendyll
- **Apply migration `20251227090000_rider_decline_reason.sql`** once it is merged (after its SQL test passes on hosted); app builds from this branch call `rider_decline_errand(errand, reason)`.
- `ActiveJobCard.tsx`, `IncomingJobCard.tsx`, `RiderJobsView.tsx`, `RiderHomeView.tsx`, `rider-work.tsx` changed (pills, one job at a time, decline dialog, map Home); expect conflicts with staging's `ActiveJobCard` changes.
- `uiDepth` outer shadows are softer across all portals, web admin included; new `uiDepth.object` and
  `KitButton` `danger` are available. No rider feature files touched, no migrations.
