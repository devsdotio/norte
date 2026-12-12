# UI/UX enhancements and revisions — plan (2026-12-10)

Owner: Dev B (Torresypther) · branch `xyp-frontend` · status: **auth/splash done (W0); W1–W6 proposed**

Source: three read-only audits run 2026-12-10 (customer flavor, rider flavor, brand/design system), code review
only — nothing was checked on a device. Each item below must be checked on a 375 pt and a 440 pt phone at the
largest text size before it is closed. Effort: S < 1 h, M ≈ half a day, L ≥ 1 day.

## W0 — Auth flow + splash hand-off (done in this branch)

- **One entry rule.** `src/lib/entry-route.ts` (`entryRoute`, tested) decides where a person belongs: phone →
  name/consent → place → Home for customers; the next registration step for riders. The entry redirect
  (`app/index.tsx`), the launch splash (`useLaunchReady`), and the Code and Name steps (`useAdvance`) all read it.
- **Redundant work removed.** Code step no longer re-reads the profile and place (`nextCustomerStep` deleted), Name
  no longer re-checks the place (`shouldOfferPlaceStep` deleted): both use the state the app already loads as the
  session arrives. Riders skip the gate after sign-in and at launch (`RiderEntryProvider` resolves the step once);
  the gate remains only as the "work it out again" screen.
- **Signed-in launch blends into Home.** Home headers (customer + rider) carry the winged-F mark (`AppHeader brand`);
  the splash emblem flies into it while the blue fades and Home's sections rise in step (`useSplashCatch`,
  `FadeIn hold`). Rider Home trusts the step resolved at launch, so it no longer draws blank behind a second check.
- If the account doesn't load after the code is accepted, the Code step says so and offers Continue (no dead end).

## Decisions needed first (do not build either side until agreed)

| # | Question | Options | Blocks |
|---|----------|---------|--------|
| D1 | Rider main-action colour — **decided (b), 2026-12-12**, applied in F5.7 | (a) keep Graphite, write it into PRODUCT §Brand + ADR-024; (b) the one main action per rider screen goes Sunset Coral | W4.6 |
| D2 | Sample stores in the live build | (a) prototype-only, Home leads with "Describe any errand"; (b) ops-curated real stores (needs a table + admin) | W1.2 |
| D3 | Account deletion | RPC design per COMPLIANCE.md (keep a phone hash, anonymise errands) — needs a migration + `rls-reviewer` | W1.1 |
| D4 | Separate rider app icon | same mark on Graphite vs. Electric Blue | W5.5 |
| D5 | Customer ↔ rider calling | allowed in Phase 1? privacy rules | W2.8, W3.7 |

## W1 — P0 fixes (before pilot)

1. Account deletion row + confirm + SECURITY DEFINER RPC (App Store 5.1.1(v)). `account.tsx`, `AccountCard.tsx`. M · D3
2. Hide fictional stores outside prototype mode. `(tabs)/index.tsx`, `stores/data.ts`. S/M · D2
3. "Store not found" page: header with Back; `AppScreen` pads `insets.top` and uses a dark status bar without a header. S
4. "Pabili here" prefills the wrong store's list; ask before replacing a list from another store. `request.tsx:74-83`, `pabili-list.tsx`. S
5. Rider Jobs: cash/tip/receipt state shared across jobs — key by job id. `jobs.tsx:63-69`. S
6. Rider Jobs: per-card errors next to the tapped button (or `scrollToTopOn`). `RiderJobsView.tsx:556`. M
7. Rider Jobs: show Incoming first / pinned "New request" banner so a countdown never runs off-screen. S
8. Store page + customer Home: one coral CTA per screen (list button → outline, promo tile off coral). S
9. Admin session-error page on brand (Electric Blue, Figtree, mark). `web-admin/src/lib/supabase/middleware.ts`. S

## W2 — Customer flow (P1)

1. Request opened from Activity: loading + error/retry state instead of the empty form; past errands show the
   tracker only with "Order again". M
2. `router.back()` guard with `canGoBack()` on request. S
3. Field-level validation errors; Create disabled state explained. M
4. Reorder the form: what → budget → who pays → drop-off → store; "what to buy" gets a write icon + label. M
5. Centre tab starts an order (Pabili / Padeliver sheet); Pabili card pushes `/request`. M
6. Tab bar: label every tab (muted inactive). S
7. Hide Messages until F5.5; Activity first-load + retry states; Padeliver icons/labels in Activity. S
8. Tracker "Your rider" row once confirmed (name, tier; Call if D5 allows). M
9. Pin picker: customer copy, Open Settings on denial, dark status bar. S
10. Account: privacy notice, help/contact, version, confirm sign-out; remove the no-op Save heart. S

## W3 — Rider flow (P1)

1. Incoming alert: repeating pattern + sound + screen-independent banner. M
2. ~~Online toggle explains why it's blocked; credit checked before the tap; confirm going offline mid-job. S~~ · F5.7
3. ~~Persistent online chip; Jobs button shows a waiting count. S~~ · F5.7 (Online button and Jobs count in the tab bar)
4. Job cards readable in sun: landmark/money in body size and full colour, big countdown, fee at title size,
   amber ink token for the no-show warning. S
5. Money labels: "Cash you can front" vs "Commission credit left"; Credit lists load/error states; copy GCash number. S
6. Registration: rejected-photo reason on Documents; tappable rejected rows + "Fix N photos" on Review; Open
   Settings when the camera is denied; sign-out + support on Review. S each
7. Call customer from an active job (D5). M

## W4 — Design system (P1)

1. Retire `src/components/ui.tsx`: add `tone="dark"` to `KitButton`/`Chip`, finish `TextField tone="dark"`,
   move the 4 auth screens, `BarangayPicker`, `ProfileRetry` one PR at a time (screenshots before/after). M
2. Sign-in island on tokens: `type.*`, `space.*`, `radius.*`, `color.onGraphite*` in `auth-shell.tsx`,
   `(auth)/location.tsx`, `name.tsx`, `hero-artifacts.tsx`, `BarangayPicker.tsx`, `ProfileRetry.tsx`. M
3. Shadow/scrim tokens (`uiDepth.inputInset`, `focusRing`, `uiColor.scrim`) replace hand-written rgba. S-M
4. `KitButton` labels may wrap to 2 lines; Dynamic Type fixes for promo price, category circles, tracker buttons. M
5. Raise `textSubtle` contrast (~#6B7085); `warningInk` token; map background from `lightColors`. S
6. ~~Apply D1 (rider CTA colour). S/M~~ · F5.7
7. Offline strip in `AppScreen` (NetInfo) + plain-English error mapping (customer + rider). M

## W5 — Brand and logo follow-through (P2)

1. Mark in the remaining headers: Account, Privacy, Services, Jobs, rider registration header (replace "Norte"
   text eyebrows). S
2. `ProfileRetry` and admin `not-found.tsx` get the mark. S
3. Blue (not coral) icons/pills in rider registration (selection colour). S
4. Admin: `title.template` per page, `apple-icon`, `text-micro` utility instead of `text-[10/11px]`. S
5. Rider app icon per D4; delete unused `assets/splash-icon.png`. S/M
6. Generate static SVGs (admin `icon.svg`, `shared/brand/assets/*.svg`) from `logoSvg()` with a check. S

## W6 — Docs (same PRs as the code they describe)

- PRODUCT §Brand: one header rule (customer + rider registration blue, rider operations graphite), CTA rule (D1),
  UI weights include 700. ADR-024 amended (logo assets exist). `tokens.ts:4` points at `tailwind.config.ts`.
- Fix stale tone comments in `AppHeader.tsx` / `AppScreen.tsx`.

## Order

W1 (needs D2/D3 for items 1–2) → W2 and W3 in parallel (different files) → W4 → W5 → W6 alongside each.
Coordinate W2.3–W2.4 (Request form) with Dev A's Pabili ordering v2 (`request.tsx`) before starting.
