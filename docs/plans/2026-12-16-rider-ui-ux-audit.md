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

## UX findings from the first pass, and what happened to them

Owners: **R** = Rendyll (F5.2 release, F5.5 chat, F5.7 rider tabs, F6.5 budget), **T** = Torresypther.
Second pass (same day, against the vault's UI/UX empirical rules): seven of the eight are fixed; one is kept.
Every fix changes only what the rider sees or reads, not behaviour, RPCs or the schema.

| # | Finding | Outcome |
|---|---------|---------|
| 1 | Job facts (drop-off, budget, cash at the door) in 14 px muted grey | **Fixed**: `JobInfo.tsx:25` is `type.body` (16) in `color.text`, icon 18 and still muted; `CustomerLine.tsx:41` is `type.body` |
| 2 | "Pin was wrong?" / "Can't do this job?" above the stage's main action | **Fixed** (R, F5.2): moved below the stage block, `ActiveJobCard.tsx:284` |
| 3 | Off-ramp type: 19/24 job titles, 12 px suki pill | **Fixed**: titles use `type.section` (18/24, same weight) in `ActiveJobCard.tsx:315`, `IncomingJobCard.tsx:123`, `RiderHomeView.tsx:211`; suki pill uses `type.caption` (13) at `CustomerLine.tsx:59`. `review.tsx:487` (14/20 white on the blue header) **kept**: see the table |
| 4 | 11 px chat day separator and list time | **Fixed** (R, F5.5): `type.caption` at `ChatThread.tsx:194` and `ChatList.tsx:218`; the in-bubble time stays `micro` (see the table) |
| 5 | Rider gate error screen off-kit (graphite page, legacy Button) | **Fixed** (T): `ProfileRetry.tsx` rebuilt on the light kit (`EmptyState`, `KitButton` accent "Try again", quiet "Sign out"); same props, same copy; also the customer launch error screen |
| 6 | Cash and tip fields squeezed side by side | **Fixed** (R): stacked full width, `ActiveJobCard.tsx:229`; "Exact ₱…" stays above "Confirm cash & complete", so the Maestro flow still finds it |
| 7 | Map legend tells pins apart by colour only | **Kept**: the legend names each colour in words, and different pin shapes would change the shared MapLibre marker (customer map too). Suggestion for later |
| 8 | Chat composer placeholder in `textSubtle` (~3.4:1) | **Fixed** (R): `color.textMuted` (~5.9:1), `ChatComposer.tsx:145` |

## Per-rule audit (vault: `Workflows/skills/ui-ux-empirical-rules.md`)

Every rider screen and the components it renders: home, jobs (incoming and active job cards, job map,
budget form, release and pin-report dialogs, past jobs), messages and chat thread, account, credit,
onboarding (tier, profile, documents, unit, review), the gate, and the kit pieces they use. Line numbers
are after this pass. **Pass**, **Fixed** (failed, fixed here), **Keep** (breaks the rule, stays, with the reason).
The vault's research-method sections (user testing with 5–8 riders) and its web-only rules (Inertia,
`min-w-0`, tables to cards) don't apply to a code audit of a React Native app.

### Laws

| Component | File:line | Rule | Result |
|-----------|-----------|------|--------|
| Tabs (Home, Jobs, Messages, Account) | `app/(rider)/(tabs)/_layout.tsx` | Jakob: bottom tab bar, 3–5 destinations | Pass (4) |
| AppHeader Back | `components/kit/AppHeader.tsx:354` | Jakob, touch target | Pass: 36 pt tall plus `hitSlop` 8, so the target is 52 pt |
| Rider home, each state | `RiderHomeView.tsx:110-195` | Von Restorff: one coral action per view | Pass: offline "Go online" / fix, pick "Accept", job "Open job" are mutually exclusive states |
| Jobs list | `RiderJobsView.tsx:174,195` | Von Restorff | Pass: only the `main` card (first pick, else first job) is coral; the rest are graphite |
| Active job card | `ActiveJobCard.tsx:135` | Von Restorff | Pass: one stage button is coral at a time; photo then settle swap the accent |
| Incoming job card | `IncomingJobCard.tsx:57` | Von Restorff | Keep: the coral countdown pill next to the coral Accept. It is status, not an action, and the time left is the reason to act now |
| Active job card | `ActiveJobCard.tsx:284` | Hick, serial position: main action first, exits last | **Fixed**: exits moved below the stage action |
| Active job card | `ActiveJobCard.tsx:138-165` | Miller: chunk the facts | Pass: status, title, customer, drop-off, cash, then map, then stage |
| Job map | `JobMap.tsx:42` | Fitts: big thumb targets | Pass: "To store" / "To drop-off" are full-width halves, 54 pt |
| Cash and tip | `ActiveJobCard.tsx:229` | Fitts, mobile layout safety | **Fixed**: stacked full width |
| All rider actions | `KitButton` (54 pt; quiet 44 pt), `Chip`, `ListRow`, `Section` action, chat icons (`TOUCH`) | Touch target ≥44 pt, ≥8 px apart | Pass |
| Job and money actions | `jobs.tsx`, `KitButton loading` | Response time, Doherty | Pass: buttons show a spinner and lock (`locked`) while the RPC runs; haptics on success and error (`jobs.tsx:270-309`) |
| Job lists | `RiderJobsView.tsx`, `ChatList.tsx` | Doherty: optimistic UI, skeletons | Keep: no optimistic accept or advance. Money and trust state change only through `SECURITY DEFINER` RPCs (ADR-016, AGENTS.md rule 8); showing a job as accepted before the server agrees could put two riders on one job |
| Loading states | `RiderHomeView.tsx:110`, `RiderJobsView.tsx:144`, `PastJobsList.tsx:64`, `ChatList.tsx:75`, `ChatThread.tsx:105` | Static-first loading | Pass: headers, tabs and section titles render as text; only the data area shows `EmptyState loading`. `ChatThread.tsx:105` was a bare spinner: **fixed** to `EmptyState loading` with a title, like the others |
| Onboarding | `OnboardingHeader.tsx:3`, `StepProgress` | Goal gradient | Pass: five steps with a progress strip |
| Active job card | `ActiveJobCard.tsx` `StepProgress` | Goal gradient | Pass: Confirmed → Shopping → On the way → Delivered |
| Money fields | `jobs.tsx:188,299,351,375` | Postel | Pass: commas stripped, ₱ is a prefix, decimal keypad |
| "Exact ₱…" | `ActiveJobCard.tsx` settle stage | Tesler | Pass: one tap fills the amount due |
| Job facts | `JobInfo.tsx:25`, `CustomerLine.tsx:41` | Contrast, outdoor reading | **Fixed**: 16 px; drop-off and cash in `color.text` (~18:1) |
| Text on light | `color.textMuted` #5F6377 on #FFFFFF | WCAG AA 4.5:1 | Pass (~5.9:1) |
| Header copy on Electric Blue | `review.tsx:487` | Contrast | Pass: white on #3760F8 (~5:1). The 14/20 size is **kept**: the header copy sits between `caption` (13) and `body` (16) to fit the blue header and stay above caption size; no ramp role for it yet |
| Coral buttons | `KitButton` accent | Contrast | Pass: graphite text on coral (white on coral fails, tokens.ts) |
| Map count badge | `map-html.ts` | Contrast | **Fixed** in the first pass (graphite on coral) |
| Chat composer placeholder | `ChatComposer.tsx:145` | Contrast | **Fixed**: `textMuted` |
| Chat day separator, list time | `ChatThread.tsx:194`, `ChatList.tsx:218` | Readability | **Fixed**: `caption` (13) |
| Chat bubble time, unread badge | `ChatBubble.tsx:191`, `ChatList.tsx:175` | Readability | Keep: 11 px `micro` inside a bubble and in a 20 pt count badge is the platform convention (iOS/Android badges); the day separator above carries the date |
| Suki pill | `CustomerLine.tsx:27,59` | Anti-squish pill, type ramp | **Fixed**: `caption`, `numberOfLines={1}`, `alignSelf: flex-start` |
| UI glyphs | all rider files | No emoji in UI | Pass: icons are Ionicons; emoji only in code comments |

### Nielsen's heuristics

| Component | File:line | Heuristic | Result |
|-----------|-----------|-----------|--------|
| Home header | `RiderHomeView.tsx:72` | 1 Visibility of status | Pass: "You're online / offline / Getting your status…" |
| Location | `rider-account.tsx:224`, `RiderHomeView.tsx:77` | 1 | Pass: last sent time, and a notice when customers can't see the rider |
| Rider words | catalog, `STATUS_LABEL`, "Pabili", "Padeliver", "suki" | 2 Real-world match | Pass: local terms riders use |
| Release, pin report, budget dialogs | `ReleaseJobDialog.tsx:53`, `PinReportDialog.tsx:55`, `BudgetRequestForm.tsx:79` | 3 User control | Pass: every dialog has a way out ("Keep the job", "Cancel") |
| Decline, go offline | `rider-work.tsx:339,296` | 5 Error prevention | Pass: confirm first, says it can't be undone, destructive styling on Decline |
| Over the new-customer limit | `jobs.tsx:180` | 5 | Pass: confirm with the cap in the message |
| Settle | `ActiveJobCard.tsx` settle stage | 5 | Pass: "Confirm cash & complete" disabled until the drop-off photo is saved, with a hint saying why |
| Lists | `RiderJobsView`, `PastJobsList`, `ChatList` | 6 Recognition | Pass: what's next is shown on the card ("Next: …") |
| Home, jobs | pull to refresh | 7 Efficiency | Pass |
| Rider gate error | `ProfileRetry.tsx` | 4 Consistency | **Fixed**: on the light kit like every other error state |
| Top-ups closed | `credit.tsx:171` | 10 Help | Pass: says to contact Norte |

### UX copy

| Component | File:line | Rule | Result |
|-----------|-----------|------|--------|
| Vehicle tier step | `tier.tsx:99` | Verb-first, specific button | **Fixed**: "Continue" → "Continue to profile" (matches "Continue to documents", "Continue to unit") |
| Unit step | `vehicle.tsx:363` | Specific button | **Fixed**: "Continue" → "Continue to review" |
| Unit photo pill | `vehicle.tsx:407` | Verb-first | **Fixed**: "Capture" → "Take photo" |
| Application submitted dialog | `review.tsx:470` | No "OK"-style buttons | **Fixed**: "Got it" → "See my status" (the screen behind shows the review status) |
| Location row | `rider-account.tsx:224` | Button matches outcome | **Fixed**: "Refresh" → "Send now" (it sends the location) |
| Receipt, budget, screenshot fallbacks | `jobs.tsx:225,310,340` | Error: what, why, what to do | **Fixed**: "…Please try again." → "…Check your connection, then submit it again / ask again / tap it again." |
| Rider details, jobs load fallbacks | `rider-work.tsx:147,168` | Error: what to do | **Fixed**: "… Pull down to try again." |
| Registration errors | `src/lib/rider-errors.ts` | Error copy | Pass: each says what happened and what to do; pinned by `rider-errors.test.ts` |
| Jobs, past jobs, messages empty states | `RiderJobsView.tsx:155`, `PastJobsList.tsx:71`, `ChatList.tsx:82` | Empty: what, why, how to start | Pass |
| Chat for a closed errand | `ChatThread.tsx:111` | Empty: how to start | Keep: "No chat here" is for an errand whose chat is gone; there is nothing to start |
| "Accept" / "Decline" | `IncomingJobCard.tsx:95` | Verb-first | Pass |
| Decline confirm | `rider-work.tsx:339` | Confirmation names the action | Pass: "Decline this request? … You can't undo this." [Decline] |
| Release dialog | `ReleaseJobDialog.tsx` | Confirmation verbs | Pass: "Give job back" / "Keep the job" |
| "Submit receipt & head out", "Submit receipt" (over-limit confirm) | `ActiveJobCard.tsx`, `jobs.tsx:180` | No generic "Submit" | Pass: names what is submitted |
| Loading copy | "Checking for jobs…", "Loading jobs…" | Loading sets expectations | Pass: short waits, the spinner sits in place of the list |

### Pre-launch checklist (rider flow)

| Item | Result |
|------|--------|
| Tested with 5–8 real users | Not done: the pilot checklist (`docs/PILOT_CHECKLIST.md`) covers rider phone checks |
| Single primary CTA per view | Pass |
| Choice reduction | **Fixed** (exits below the main action) |
| Response latency | Pass (spinners, locked buttons, haptics) |
| Doherty / optimistic UI | Keep (ADR-016, see above) |
| Contrast AA | Pass after fixes |
| Touch targets | Pass |
| Platform conventions | Pass |
| Action-first buttons | **Fixed** (5 labels) |
| 3-part error copy | **Fixed** (5 fallbacks) |
| Actionable empty states | Pass (one keep) |
| Safe destructive actions | Pass |
| Concentric radii / modal alignment | Alignment and row heights pass; concentric radii **keep** for now (kit-wide, see below) |

### Rules from the scope note (third pass)

Not applicable to an Expo React Native app, so not audited: the vault's **"Data Rendering & Instant
Navigation Performance"** section (Inertia persistent layouts, prefetch, SWR, `Cache::flexible`, lazy
`import()`), the Tailwind specifics in **"Mobile layout safety"** (`min-w-0`, `overflow-x-hidden`,
`>=16px` inputs against iOS zoom, parallax gating), and **mobile table-to-card conversion** (no tables).

| Component | File:line | Rule | Result |
|-----------|-----------|------|--------|
| Home, jobs, past jobs, messages, credit | `RiderHomeView.tsx:94`, `RiderJobsView.tsx:96-144`, `PastJobsList.tsx:37-64`, `ChatList.tsx:58-75`, `credit.tsx:149-156` | Static-first loading: static labels as real text, only dynamic values placeholdered | Pass: headers, tabs, section titles and stat labels render as text while loading; figures show "—" and lists an in-place `EmptyState loading`. No shimmer skeletons in the app; the spinner sits where the data goes |
| `Card` (radius 24, padding 16) holding `KitButton` / `TextField` (radius 18) | `kit/Card.tsx:51,69`, `kit/KitButton.tsx:82`, `kit/TextField.tsx:93` | Concentric radii: R_inner = R_outer − padding (24 − 16 = 8) | **Keep**: the kit's soft-3D corners are shared by every customer and rider screen; a rider-only fix would make rider buttons differ from the customer's (Jakob, consistency). It needs a kit decision by both devs (radius scale or card padding), like D1–D5 in `docs/plans/2026-12-10-ui-ux-enhancements.md` |
| `Dialog` (radius 32, padding 20) with buttons (18) | `kit/Dialog.tsx:156-157` | Concentric radii (32 − 20 = 12) | **Keep**: same kit-wide reason |
| `Dialog` header, body, footer | `kit/Dialog.tsx:156,190` | One horizontal padding across header, body and footer | Pass: one `padding: space.xl` on the panel; icon, title, body and the action stack share it |
| Release, pin report, budget, submitted dialogs | `ReleaseJobDialog.tsx`, `PinReportDialog.tsx`, `BudgetRequestForm.tsx`, `review.tsx:470` | No double boxing, no orphan grid cells | Pass: options are a single column of `OptionCard`s, no nested bordered box |
| Decline / Accept | `IncomingJobCard.tsx:95-104` | Same height in one row | Pass: outline and accent `KitButton`, both 54 pt |
| To store / To drop-off | `JobMap.tsx:46-64` | Same height in one row | Pass: both outline, 54 pt |
| Stat tiles | `credit.tsx:150`, `rider-account.tsx:104` | Same height in one row | Pass |
| `StatusPill` | `kit/Feedback.tsx:27` | Nowrap pills | **Fixed**: `numberOfLines={1}`, so a long status can't wrap into a misshapen pill (kit piece; also used on the customer side, labels are short so nothing changes there today) |
| Suki pill | `CustomerLine.tsx:27` | Nowrap pills | **Fixed**: `numberOfLines={1}` |
| ID type chips | `profile.tsx:281` | Nowrap, 8 px apart | Pass: `Chip` text on one line, `flexWrap` with `gap: space.sm` |
| All rider UI text | `app/(rider)`, `features/rider`, `features/chat`, `components/kit` | No emoji or emoji-rendered glyphs (⚠ ✅ ↗ …) in UI chrome | Pass: scanned U+2190–21FF, 2600–27BF, 2B00–2BFF and astral emoji; hits only in code comments. Icons are Ionicons vectors. `·`, `₱`, `×` are text, not emoji |
| Cash collected and "Exact ₱…" | `ActiveJobCard.tsx:231` | ≥8 px between touch targets | **Fixed**: they touched (0 px); now `gap: space.sm` |
| Neighbouring buttons and chips | `IncomingJobCard` (12), `JobMap` (8), `Dialog` actions (8), `BudgetRequestForm` (8), stat rows (8), onboarding chips (8), job card items (16) | ≥8 px between touch targets | Pass |
| Onboarding steps | `documents.tsx:177`, `profile.tsx:210`, `review.tsx:226`, `tier.tsx`, `vehicle.tsx` | Primary action in the bottom half, thumb reach | Pass: `BottomBar` pins the step button to the bottom |
| Active job card | `ActiveJobCard.tsx` stage block | Thumb reach | Pass after the reorder: the stage button ends the card's main content, with the exits below it |
| Rider home "Go online" / "Accept" / "Open job" | `RiderHomeView.tsx:160,188`, `IncomingJobCard.tsx:98` | Thumb reach | **Keep**: on a 375×812 phone these sit in the upper half (Go online ≈ y 360 of 812, measured in the prototype), inside the scrolling card that explains them; the bottom edge belongs to the floating tab bar (F5.7). Pinning them to a bottom bar is a layout change to Rendyll's home and tab design: suggestion only |
| Credit "Send for approval" | `credit.tsx:212` | Thumb reach | Keep: the button follows its two fields in the form; top-ups aren't open yet (`credit.tsx:171`) |

## Verification (second pass)

- `pnpm typecheck` pass; `pnpm test` 953 pass (shared 599, web-admin 28, mobile 326); mobile lint 0 errors,
  245 warnings (at the ratchet).
- Prototype `/prototype/jobs` at 375×812: accepted a pick and reached the **active-job card**. Title at 18 pt,
  job facts at 16 px in graphite, then the tracker, "Start shopping", and "Pin was wrong?" below it.
  The prototype does not pass `release`, so "Can't do this job?" wasn't on screen; the cash stage needs a
  receipt photo the web prototype can't take, so the stacked cash/tip fields were checked in code only.
  `ProfileRetry` was not reachable in the prototype.
- Maestro flows: no label they tap was renamed ("Take drop-off photo", "Exact ₱.*", "Confirm cash & complete",
  "Submit receipt & head out", `receipt-total`).

## Verification (third pass)

`pnpm typecheck` pass; `pnpm test` 953 pass; mobile lint 0 errors, 245 warnings. The third pass only added
`numberOfLines={1}` to two pills and a gap under the cash field; not rechecked in the prototype (the cash
stage needs a receipt photo the web prototype can't take).

## For Rendyll

First pass: `ChatBubble.tsx` one literal → `TOUCH` (no visual change).

Second pass, all visual or copy, no behaviour:
- `ActiveJobCard.tsx` (F5.2/F6.5): "Pin was wrong?" and "Can't do this job?" (with the "Contact Norte"
  line) moved from above `StepProgress` to after the stage's main button; cash and tip fields stacked
  full width instead of a row; title `type.section` instead of `title` overridden to 19/24.
- `IncomingJobCard.tsx`, `RiderHomeView.tsx`: titles `type.section`.
- `JobInfo.tsx`, `CustomerLine.tsx`: 16 px body, job facts in `color.text`.
- `jobs.tsx`: three fallback errors now say what to do.
- `rider-work.tsx`: two load errors end with "Pull down to try again."
- `ChatThread.tsx` (F5.5): day separator `caption`; the first-load spinner is `EmptyState loading`
  ("Loading messages…"). `ChatList.tsx`: list time `caption`. `ChatComposer.tsx`: placeholder `textMuted`.

Third pass: `ActiveJobCard.tsx` 8 pt gap between "Cash collected" and "Exact ₱…"; `kit/Feedback.tsx`
`StatusPill` text on one line.

Left as suggestions: pin shapes on the map (finding 7); pinning home's main action to the bottom
(thumb reach); concentric radii in the kit (needs both devs). Optimistic accept is ruled out by ADR-016.
