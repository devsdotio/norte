# App lock: one SMS per phone, then PIN or fingerprint (F1.12)

**Status:** proposed 2026-12-10 · **Feature:** F1.12 (new) · **Decision record:** ADR-042 (to add) ·
**Builds on:** F1.1 phone OTP, ADR-041 Semaphore hook (`feat/F1.1-semaphore-sms-hook`)

## Why

Every SMS code costs money (1 Semaphore credit, about ₱0.56, ADR-041). The developer wants a code
only when someone signs up or verifies their number on a phone; after that the app should open with
a PIN or fingerprint/face. One SMS when a rider or customer moves to a new phone (or forgets the PIN)
is fine.

What the app does today (checked 2026-12-10): the Supabase session is kept on the phone
(`apps/mobile/src/lib/supabase.ts`, AsyncStorage, auto refresh) and the local config sets no
session time limit, so a code is already sent only on sign-up, after **Sign out**, on a new phone,
after a reinstall or after clearing app data. The repeat cost therefore comes from signing out and
from new phones. The lock makes "stay signed in" safe: a lost or shared phone no longer opens
straight into someone's account, credit or float. The session itself is stored unencrypted today.

## Goals

- A code is texted only when a phone has no session: sign-up, a new phone, reinstall, after the
  person chooses Sign out, after too many wrong PINs, or "Forgot PIN?".
- **Riders must** set a lock before they can use the rider screens (onboarding and home). Existing
  riders are asked on their next open.
- **Customers may** set one: offered once after sign-up (skippable), and on/off in Account.
- Unlock with fingerprint/face where the phone has it enrolled, PIN always available.
- The session is encrypted on the phone.
- Updating the app keeps everyone signed in (an upgrade that signs people out would cost an SMS each).

## Non-goals

- A PIN that signs in on another phone (rejected: works like a weak password with no server lockout;
  see Approaches).
- Server knowledge of whether a lock is set.
- Hiding the screen in the app switcher, locking the web previews, Face ID in Expo Go (it needs a
  development build; fingerprint and PIN work in Expo Go).

## Anti-goals (a failure even if it works)

- The lock stops a rider from finishing a delivery with no signal: unlocking must never need the network.
- The lock stops background work: location sharing, Realtime and timers keep running while the
  lock screen shows (it is UI only).
- A PIN kept in plain text, or a way to guess PINs without limit.
- The update signs existing users out.

## Approaches (decided: A)

- **A. Lock that lives on the phone (chosen).** Biometrics through `expo-local-authentication`, a
  PIN stored only as a salted hash in `expo-secure-store`, wrong tries counted on the phone, too many
  → sign out (one SMS to get back). No database change, works offline. Trade-off: "riders must set a
  lock" is enforced by the app, not the server.
- **B. A plus a server flag for "lock set".** Rejected: the server would only have the phone's word,
  so it adds a migration and tests without real protection.
- **C. PIN checked by the server.** Rejected: unlocking would need signal (a rider in a dead zone
  couldn't open the app mid-delivery), and a lockout that survives a reinstall adds nothing because
  a reinstall already costs an SMS.

## Behaviour

**When the lock asks** (if this phone has a lock for the signed-in user)
- Cold start: always.
- Back to the foreground after **5 minutes or more** in the background (`AppState`). Shorter trips
  away (Maps, GCash, the camera) don't ask.
- Never on the sign-in, code, or set-PIN screens, and never while signed out.

**Lock screen**
- Covers the whole app above the router, so no screen or deep link shows through.
- With biometrics on, asks first: Fingerprint or face, or PIN (changed 2027-01-02; the prompt used to open by itself over
  the PIN pad). Without biometrics, the PIN pad at once.
- PIN pad: 4 digits (same length people know from GCash MPIN). Wrong PIN shows how many tries are left.
- **5 wrong PINs in a row** (counted across restarts) → sign out on this phone only (`scope: "local"`) → phone screen
  ("Too many wrong PINs. Sign in again with a code."). A correct PIN or biometric resets the count.
- **Forgot PIN?** → confirm ("You'll get a new SMS code") → sign out → phone screen.

**Setting the PIN**
- Enter 4 digits, then again to confirm. Refuse all-same digits and straight runs (1111, 1234, 4321).
- Then, if the phone has biometrics enrolled: "Use fingerprint/face to unlock?" Yes / Not now.
- **Riders:** the rider gate (`apps/mobile/app/(rider)/gate.tsx`) sends a signed-in rider with no
  lock to the set-PIN screen before onboarding or home. No skip.
- **Customers:** after the Place step (or its skip) on first sign-up, one "Protect your account"
  screen with Set a PIN / Skip; then never again unless they turn it on in Account. "Offer shown" is
  kept per user on the phone, like the existing skipped-Place flag (`clearPlaceSkipped`). Customers who
  signed up before this ships are not shown the offer (pilot hasn't started); Account has the switch.
- **Account settings** (both flavors): change PIN (asks the current one), biometrics on/off,
  customers can turn the lock off (asks the PIN). Riders can't turn it off.

**Sign out** stays (switching accounts, handing a phone over) with a line under it: "Signing out
means a new SMS code to get back in." Riders still go offline first, as today.

**Lock data is per user per phone.** Signing out keeps this phone's lock for that user's next sign-in (changed
2027-01-02, ADR-042); too many wrong PINs, "Forgot PIN?" and account deletion erase it. Signing in
as someone else starts without a lock. A new phone has no lock (and needs the SMS anyway).

## Session encryption

- Switch the Supabase client's `storage` to the encrypted store Supabase documents for Expo
  (`LargeSecureStore`): a random AES-256 key per item in `expo-secure-store`, the encrypted session in
  AsyncStorage (SecureStore alone can refuse values over ~2 KB on iOS). Deps: `expo-secure-store`,
  `aes-js`, `react-native-get-random-values` (+ `@types/aes-js`).
- **Migration:** on first read after the update, a stored value that is a plain session (JSON) is
  returned as is and written back encrypted, so nobody is signed out.

## Configuration and shared logic

- Numbers in `PHASE1_BOGO` (non-negotiable 3): `appLock: { relockAfterMinutes: 5, maxPinAttempts: 5,
  pinLength: 4 }`.
- Pure rules in `@norte/shared` with Vitest tests: when to ask (cold start / time in background),
  PIN rules (length, digits only, weak-PIN list), attempts left and when to sign out, whether a
  flavor requires a lock.

## Tests

- Shared (Vitest): the rules above, including the 5-minute boundary and the 5th wrong PIN.
- Mobile (Vitest): the encrypted store round-trips, reads and re-encrypts a plain session, and
  removes both halves; PIN hash never equals or contains the PIN and differs per salt.
- Maestro (nightly): a `set-pin` subflow after the rider signs in and an `unlock` subflow after each
  `launchApp` that keeps state (the emulator has no fingerprint enrolled, so the PIN path runs).
  Editing the existing rider flows is a deliberate behaviour change: log it in
  `docs/team/TEST_CHANGES.md`. Customer flows (`customer-pabili`, `padeliver`) add one tap on **Skip**
  at the "Protect your account" screen; same log entry.
- By hand: Expo Go on Android (fingerprint + PIN), iPhone (PIN; Face ID waits for a dev build).

## Docs to update with the build

ADR-042, `PHASE1_LOCKED.md` ("Sign-in: phone OTP only" → OTP when a phone has no session, then the
app lock), `BLUEPRINT_ALIGNMENT.md` T7, `FEATURES.md` + `PHASE1_STATUS.md` (F1.12), `PILOT_CHECKLIST.md`
(R1/C1 notes), `docs/COMPLIANCE.md` if it lists device security.

## Left to the builder

- Hash function for the PIN (salted; never plain text, never logged), and where the attempt count
  and "went to background at" time are kept (secure storage for the count).
- Exact screen layout and copy, within the mobile kit and brand tokens.
- How the lock overlay reads auth state (inside `AuthProvider` in `app/_layout.tsx` or beside it).
- Whether prototype mode shows the lock (it should be off on web, where secure storage doesn't exist).
