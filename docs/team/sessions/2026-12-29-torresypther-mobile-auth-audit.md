---
date: 2026-12-29
dev: torresypther
agent: claude-code
branch: xyp/auth-ux-fixes
features: [F1.1, F1.2, F1.12, F1.14]
---

# Mobile UI/UX audit, part 1: auth pages

## Goal
Audit the mobile app's UI and UX screen by screen, starting with the auth pages, then fix findings 1–3 and 5–8.

## Done
- Walked the customer sign-up in a browser (prototype mode) at 360×800, 375×667 and 440×956. PIN, Protect and lock screens were read in code only (the app lock is off on web).

Must fix (as found):
1. `(auth)/name.tsx`: at 375×667 and 360×640 the consent box sits under the pinned footer, and Continue is disabled with no reason shown.
2. `(auth)/name.tsx`: Back lands on `/phone` while signed in (seen with browser Back). `location.tsx` is probably the same; `gestureEnabled: false` only covers iOS.
3. `lock/PinPad.tsx`, `otp-field.tsx`: on Android, after the keyboard is closed, tapping the boxes probably doesn't reopen it, because React Native's `focusTextInput` skips a field that is already focused. From code only: confirm on a phone.
4. `CUSTOMER_PRIVACY_NOTICE` is still a draft and says to contact support to delete an account; the app has its own delete screen (F1.15).

Should fix (as found):
5. `verify.tsx`: the keyboard doesn't open by itself (deliberate in code), which costs a tap and may stop SMS code suggestions.
6. `verify.tsx`: the masked number hides typos.
7. `phone.tsx`: 10 digits starting with 0 enable Send code, then fail with a vague error.
8. `ContactNorte.tsx`: "Message on Facebook" overflows its button at 360 wide.
9. `auth-shell.tsx`: the tracker jumps from 2 steps to 4 after the code.
10. `ui.tsx` `ErrorText`: no Figtree font, and the field has no error border.
11. `location.tsx`: only the barangay field shows at first at 360×800.

Nice to have: repeated tag line and headings, dark icon on the selected blue chip, phone number grouping, privacy link on Phone.

Fixed on `xyp/auth-ux-fixes`:
- 1: `auth-shell.tsx` drops the hero to its logo row for forms with a pinned action when the usable height is under 740. Continue on Name can always be tapped and says what is missing.
- 2: new `src/lib/use-sign-up-back.ts` for Android Back after the code step. Name, Location and a rider's required PIN ask to sign out, then return to the same phone step with the number kept. Protect, the optional PIN and the fingerprint question go on to Home (or the next rider step). A customer who tapped "Become a rider" goes back to ordering.
- 3: new `src/components/focus-input.ts`, used by `PinPad` and `OtpField` (also the rider's handoff code): drops a stale focus so the keyboard comes back.
- 5: the Code step focuses its boxes on arrival. 6: it shows the full number (`formatPhoneE164` replaces `maskPhoneE164`).
- 7: `phoneDigitsNeeded` (11 for 0…, 12 for 63…, else 10), and a clearer error in `auth-context.tsx`.
- 8: `ContactNorte` buttons are stacked everywhere they show.

## Decisions
- Back during sign-up offers sign-out, rather than doing nothing, so someone who used the wrong number has a way out.
- The raised 3D look on auth stays (ADR-065).

## Not done / loose ends
- Try on an Android phone: 2, 3 and 5 depend on the real Back button and keyboard.
- Still open: 4 (needs the final reviewed text), 9, 10, 11 (better on short screens only) and the nice-to-haves.
- Next to audit: customer Home and order flow, then rider screens.
- Not checked: large text, screen readers, real SMS.

## Verification
- Mobile typecheck clean, lint 0 errors, 607 mobile tests pass, `pnpm check:tests` OK (one test replaced, logged in `TEST_CHANGES.md`). Shared, admin and SQL tests not run: nothing there changed.
- Back tested in a browser with a simulated Android button and phone storage: 6 situations, all correct. No automated test covers it (the mobile tests do not render screens).
- Sign-up walked in a browser at 360×800, 360×640 and 375×667, with no console errors.

## For Rendyll
- Number 4: the customer privacy notice needs its final text before launch, including in-app deletion.
