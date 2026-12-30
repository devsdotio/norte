---
date: 2026-12-30
dev: torresypther
agent: claude-code
branch: xyp/mobile-workflow-ui
features: [F1.1, F1.12]
---

# Mobile UI pass: scrolled headers, still sign-in steps, pigeon on more screens

## Goal
Fix the customer Home header when scrolled, stop sign-in steps from scrolling, check the main customer and rider
screens, and show the pigeon on more of them.

## Done
- **Scrolled Home header** (customer `HomeHeaderMap.tsx`, rider `RiderHomeMap.tsx`): the map turns solid Electric Blue
  as the page scrolls, and the customer's riders pill fades out. Customer Home now pins 72 pt like rider Home (was 176).
- **Sign-in steps** (`auth-shell.tsx`): Welcome, Phone, Code, Protect and Set PIN stay still. The hero drops its
  drawing, then height, then its headline until the step fits. Name and Location pass `form` and still scroll.
- **Customer titles stay pinned** (`pinHeader`) on Services, Activity, Messages, Account, Suki, Vouchers, and on the
  shared Privacy and Delete account. Content used to slide under the white status bar icons.
- **Pigeon** on more screens: rider Home while
  waiting and on a job (replaces the bike with speed lines); empty top-ups.
- **Follow-up after #183 (PR #184, merged to `staging`):** the request form (Shop, Delivery and the errand on screen) and the store page keep a slim
  bar on scroll. The request form uses the one-row header, so its title is smaller. In every pinned header
  (`AppHeader.tsx`) the lower part now slides under a solid cover instead of fading out in the first 48 pt.
- **Sign-in is flat** (also #184): no gradients, inner shadows or glows in `auth-shell`, `ui.tsx`, `otp-field`,
  `side-choice` and the Location form; the coral focus ring stays. `depth` and `sheen` are gone from the mobile kit.
- **Peeking pigeon on every sign-in step** (`PeekingPigeon`, scene `peek`): it looks over the top edge of the dark sheet,
  blinks and ducks. Takes no height. The tilted cards (`hero-artifacts.tsx`) stay in the upper right, now without a
  shadow and beside the wordmark; on short screens they are the first thing to go.
- **Commit and PR message conventions** written down in `CONTRIBUTING.md`, with the PR template and `AGENTS.md` rule 12 to
  match. They describe what the history already does. Also fixed there: branch from `staging`, CI by hand only.
- **Pigeon removed from the Shop and Delivery request forms** (`CustomerHomeView.tsx`, PR #186, merged to `staging`): it only took space above the
  photo and budget fields.
- **Icons that help scanning, both sides** (also #186): new kit `IconTile` behind every `ListRow` icon, on job titles
  (`JobTitle`: basket = Shop, box = Delivery), vouchers, the fee card and the rider's weekly figures. `SummaryRow` takes
  `icon` and `saving` (green, for vouchers). Job stage titles have icons too.
- **Store banners**: the category icon is light blue for every category (coral on blue was hard to see); `storeLook` lost
  its `tone`.
- **Promo code**: Apply sits beside the field (`TextField` `action`); the error clears when you type again.
- **Spacing audit, both sides** (branch `xyp/mobile-workflow-ui`, after #186): one rhythm, now written in
  `.claude/rules/ui.md`. Rider job cards have groups instead of one tight column; section titles with a link sit as
  close to their content as plain ones; stacked option cards are 12 apart and a selected one no longer shifts up 3 pt;
  pills sit in the middle of their row (`ListRow`, vouchers); the "Riders ready" bar clears the round Services button;
  the store page map keeps its card's round corners.

## Decisions
- A pigeon must say something (empty, error, waiting, done). No filler in forms.
- ADR-065 amended: sign-in no longer keeps the soft 3D look.
- The pigeon was tried small in four customer headers (#183) and taken out again (#184): it looked forced. Use it as
  an illustration with room around it, not as a badge on a component.
- Fixed pigeon spots, not random ones, so a screen looks the same each visit. None on requests to accept, payment
  forms or account deletion.
- If a still step cannot fit even with the smallest hero (very large text, keyboard open), it can still scroll:
  otherwise its button could be out of reach.

## Not done / loose ends
- Not tried on a phone, including the request form with the keyboard open under the pinned title. Protect and Set PIN do not open on the web, so those two were not seen.
- No task-by-task count of taps was done; the check was visual.
- Real shop photos: not added. Wikimedia Commons has no photo tagged near Bogo that shows a shop, and its text search was
  down. Stores have no photo column; it needs our own or the owner's photo plus a migration (merchants are Phase 2).
- Not seen on screen: the rider's door stage (photo, code, cash) and the customer's "Pay" row with the new icons.

## Verification
- `apps/mobile`: typecheck clean, 644 tests pass, lint 0 errors / 243 warnings (limit 245). `pnpm check:tests` OK.
- Chrome with prototype data at 390×844: customer and rider main screens, Home at several scroll positions.
- Follow-up: request form and store page at 390×844 and 360×640, rider Jobs, Account and Credit at 390×844.
- Welcome, Phone and Code measured at 390×844, 412×732, 375×667, 360×640 and 320×568: none scroll.
- Icons and promo field (`bb0384d`, #186): typecheck, 644 tests and lint again; Chrome at 390 px through the order flow and
  the rider job up to the receipt. #186 has no conflicts and its Vercel checks passed; merged to `staging`.
- Spacing audit: every main screen on both sides compared before and after at 390 px, Home and Account scrolled to the end at
  360×640. Typecheck, 644 tests and lint again.

## For Rendyll
- ADR-065 is amended (sign-in is flat too): please confirm, asked in PR #184.
- Please review the commit and PR conventions in `CONTRIBUTING.md`; nothing enforces them automatically.
- App only: no migration, no env change. New sign-up forms on `AuthShell` need the `form` prop to scroll.
