# Mobile audit before the development build — 2027-01-02

Code audit of `apps/mobile` on `staging` (`39c0094`) in six passes: build, security, UI, customer UX, rider UX,
optimization. Nothing was run on a phone and no EAS build was started. "Fixed" means fixed on
`xyp/mobile-dev-build-audit`, with automated checks only.

**Result:** no build blocker found. The Android bundle builds and no server call in the app mismatches the migrations
in the repo (the hosted database was not compared).

## Fixed

| Area | Problem | Now |
|---|---|---|
| Security | Opening Norte with no signal after about an hour showed Sign in; when signal returned the person was in with no PIN and the PIN was deleted | The app waits ("No connection. Trying again…") and the PIN is still asked |
| Security | `norte://set-pin` could set a new PIN without the old one | The old PIN is always asked; the screen is empty while locked |
| Security | Killing the app during the sign-out after 5 wrong PINs allowed more guesses | No more guesses; it signs out |
| Security | Android cloud backup on; microphone permission requested but unused | Both off (native change: needs a new build) |
| Orders | A lost reply when placing an order could place it twice | The order is looked up by its fee quote before another is placed |
| Network | Requests had no time limit | 20 s, or 90 s for uploads and Edge Functions |
| Rider | Approximate location was accepted, then "I'm here" kept failing | Precise location is required to go online and at the door |
| Rider | No warning when GPS was turned off with background location running | Warning within a minute |
| Rider | Fastest rider offers could appear 30 s into a 45 s window | Jobs reload when the push arrives |
| Rider | Handoff code field could stay hidden after a dropped connection | It shows when the server asks for the code |
| Push | Registration was tried once per app run | Tried again each time the app is reopened |
| Customer | "Photos didn't attach" message was wiped at once; location "denied" looped to Settings; raw GPS errors; blank Activity while loading | Fixed |
| UI | Lock screen actions behind the keyboard; white status icons on the pin picker; cut-off receipt swipe label; undimmed navigation bar under dialogs | Fixed in code, check on a phone |
| Speed | All 15 icon fonts and unused Figtree weights shipped; the session was decrypted on every request | Exported bundle 12.7 → 9.4 MB; session kept in memory |

## Still open

**Worth doing before the pilot**
1. ~~Photos and the order draft are lost if Android kills Norte behind the camera.~~ Fixed 2027-01-02
   (`capture-recovery.ts`): the same form reopens with its draft and photo. Check on a phone, step 13.
2. ~~A failed drop-off or ID photo upload has to be retaken.~~ Fixed 2027-01-02: the photo is kept and can be sent
   again while Norte stays open. Check on a phone, step 14.
3. Camera refused twice during rider registration: no "Open settings".
4. Rider Unit step has no Try again after a failed load (`onboarding/vehicle.tsx`).
5. Sign out has no confirmation, even during a job (`rider-account.tsx`, `account.tsx`).
6. A phone signed out with "Forgot PIN?" right after a cold start can keep getting the account's pushes
   (`push-registration.ts` keeps the token only in memory).
7. One account on both developers' builds breaks its pushes: Expo refuses a batch with tokens from two projects
   (`supabase/functions/send-push/push.ts`).
8. ID photos stay in the app's cache after upload; the saved chat list stays after sign-out.

**Later**
- Store or suki dropped silently when it can't be loaded; Back leaves the order form without asking.
- Continue and Create request sit under the keyboard while typing (`AppScreen.tsx`).
- Store page has no Back button while loading or on an error. Placeholder text contrast is 3.4:1.
- Looping art keeps running on hidden tabs; one chat message costs about 8 requests; the errand reload is serial;
  the launch splash takes at least 2.5 s.
- 12 Expo/React Native packages are behind the versions Expo lists for SDK 58. Left alone: these versions
  are close to the ones that last built. Update them in their own PR.

**For Rendyll**
- `https://norte-admin-weld.vercel.app/api/app-status` answers 404 `DEPLOYMENT_NOT_FOUND`, so minimum version and
  outage notices can't work. The app carries on without them.
- `version` is still `0.0.1` although `react-native-maps` was added. Bump it before the next preview or production
  build or `eas update`: an update sent to an older `0.0.1` build would crash.

## Development build

An older development build can't run this code (no native map module). Build a new one.

1. Optional: Google Maps key. Set `GOOGLE_MAPS_ANDROID_API_KEY` **both** on EAS (`development`) and locally, or in
   neither. With neither, the map is the OpenFreeMap web view. Adding it later needs another build.
2. From the repo root: `pnpm install --frozen-lockfile`
3. `cd apps/mobile`, `npx eas-cli whoami`, `npx eas-cli project:info`: check it is the project you mean to use.
4. `npx eas-cli build --profile development --platform android` (from `apps/mobile`, not the root)
5. On the phone, uninstall any Norte build signed by the other project, then install the new one.
6. `pnpm --filter @norte/mobile live --clear`. **Not `dev`:** that runs the fake backend, whatever `eas.json` says.
   Phone on the same Wi-Fi. `--clear` is needed once: an old Metro cache here could not find `@norte/shared`.

Judge speed, error wording and background location on a `preview` build: a development build runs slow,
unminified code from the computer and shows raw server errors on purpose.

## Phone test, in order

**Both sides**
1. Sign in with a test number. Do the code boxes stay above the keyboard? (Not settled from code; check first.)
2. Set a PIN, close Norte, reopen: PIN dots and "Forgot PIN?" above the keyboard, also on a small phone.
3. Close Norte for over an hour, turn on airplane mode, open it: "No connection", then PIN once signal is back.

**Customer**
4. Location: deny, allow in Settings, come back, tap again.
5. Shop order with a camera and a gallery photo; drop the connection while placing it; only one order in Activity.
6. Delivery order, pin picker, chat with a photo, rating, problem report.
7. Chat push with Norte closed: tap, PIN, the right chat opens.

**Rider** (approved, minimum credit, inside Bogo or a mock location)
8. Go online with GPS off, then Approximate, then Precise.
9. Allow "all the time", lock the phone for 15 minutes, check the notification and "Last sent".
10. Turn GPS off while online: a warning within a minute.
11. Fastest offer with Norte open; full Shop job with a receipt over budget and the handoff code.
12. Dialogs and sheets with 3-button navigation.

**Norte closed behind the camera** (either side)
13. Open the camera from a half-filled Shop order, run `adb shell am kill com.norte`, then take the photo. Norte
    restarts, asks the PIN and reopens the order with the text and the photo. Repeat for a receipt, a drop-off photo,
    an ID photo and a chat photo. Use a `preview` build if the development build opens its launcher instead.

**Photo with no signal** (rider)
14. In airplane mode take an ID photo, the unit photo and a drop-off photo. Each keeps the photo; turn signal on and
    tap Send again (Send photo again on the job).
