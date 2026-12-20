# Pabili flow v3: a faster order, a faster rider, a handoff code at the door — design

**Date:** 2026-12-19 · **Features:** F2.1 (request), F2.2 / F2.8 (picking a rider), F2.5 (receipt), F2.6 (door
settlement), F3.4 (proof of delivery) · **Phase:** 1 (Bogo)
**Status:** Draft for approval · **Builds on:** ADR-026/027/031/033/037/038/045, F6.5, F5.5
**Proposes:** ADR-050 (handoff code at drop-off), ADR-051 (arrival check at drop-off)

## Why

The Pabili loop works end to end, but it asks too much of both sides:

1. **The order form is one long page** (`app/(customer)/request.tsx`, 844 lines): items, budget,
   drop-off, store, payment and fees all at once. A first-time customer has to scroll and read
   everything before the button does anything.
2. **Ordering the same thing again** means typing it again. Nothing is remembered.
3. **The customer can't show what they want.** No photo, no screenshot of a list (F2.1 gap).
4. **The rider's receipt step is a form** (type a total, take a photo, press submit) when it could be
   a 10-second reflex done one-handed at the store counter.
5. **Nothing proves the goods reached the customer.** Today the rider takes a drop-off photo and
   taps "Confirm cash & complete" alone. A customer who says "I never got it" leaves only a photo
   and the rider's word, and the rider has no way to show the customer was really there.

Same goal as before: **Pasabuy in Bogo, the customer describes the errand, a rider buys it with
their own float, cash at the door, the fee fixed before anyone commits.** This design does not
change any of that. It changes how many taps it takes and adds one check at the door.

## Decisions taken (developer, 2026-12-19)

| # | Question | Decision |
|---|----------|----------|
| 1 | "Rider picks the store": is the fee unknown until the rider chooses? | **No.** ADR-037 stands: an "anywhere" order uses the zone's `no_store_fee`, so the customer always sees the fee before ordering (ADR-031). The store the rider used is recorded as evidence, never as a price input |
| 2 | Can the customer back out after the rider starts shopping, paying the rider a trip fee? | **No change for the pilot.** The customer cancels only before shopping starts. After that: cancel by agreement before a receipt (ADR-038), otherwise ops cancels and the "to settle" case handles it |
| 3 | When is the handoff code needed? | **Every Pabili and Padeliver**, with a "can't get the code" fallback that opens after 5 minutes at the drop-off |
| 4 | How much of the rider's spent abono does Norte repay when a customer refuses the order? | **Deferred.** Keep the "to settle" case + `customer_at_fault` + suspend. The repayment share is decided later with both developers, in `docs/PAYMENTS.md` |

## Goals

1. **A repeat order takes 2 taps** (Activity → "Order again" → "Find a rider"). **A new order takes
   no more than 4 short screens**, each with one question and one button.
2. The customer can **attach up to 3 photos** of the item or of a written list.
3. **The rider's store step takes under 10 seconds:** Done shopping → camera → total → swipe.
4. **Goods change hands only with the customer's consent:** the rider needs the customer's 4-digit
   code, or uses an ops-reviewed fallback.
5. Every proof a dispute needs is recorded without extra taps: where the rider bought the items,
   where they stood at the door, the code check, the drop-off photo.
6. **Nothing already working breaks.** No new errand status. Installed app builds keep working
   until ops turns the code check on.

## Non-goals

- Changing fares, commission, float, caps or settlement modes.
- A trip fee for a customer who backs out (decision 2), or rules for repaying abono (decision 4).
- Recording GCash/Maya payments made at the door. The rider still records cash. A transfer
  is the rider's call, as today.
- Banning by device ID. A phone ban already works (one account per phone, F1.8, suspend).
- Live rider tracking on a map during delivery, ETAs, turn-by-turn.
- Building Fastest rider here. F2.8 keeps its own design (ADR-027); this spec only fixes how the
  rider step *looks*, so F2.8 slots into it.
- Merchant catalog or menus (Phase 2, ADR-019).

## Anti-goals

- **The fee or the total changing in a way the customer didn't see first.**
- **A rider completing a delivery the customer didn't receive** without ops seeing it.
- **The code being guessable or readable by the rider's app.** The rider's app never receives the
  code or a hash of it (a 4-digit hash is cracked in milliseconds).
- **A rider stuck at a gate** because the customer's phone died. The fallback always exists.
- **An installed app build that can't finish a job** because the server started asking for a code
  it doesn't send.
- More taps for the rider than today, on any step.

---

## UX principles (apply to every screen below)

These are the bar for "seamless, fast, easy". A reviewer should be able to check each screen
against them.

1. **One question per screen, one primary button.** The primary button is full width, pinned to
   the bottom (thumb zone, above the safe area), and its label says what happens next ("Find a
   rider", not "Submit").
2. **Smart defaults, never empty.** Saved place picked, "Rider picks the store" picked, payment
   suggested, budget preset suggested. The customer *changes* things, they don't *fill* them.
3. **Never wait on the network to show a screen.** Screens render from what the phone has. Network
   results (quote, rider list) fill in with a skeleton, and a failure shows a Retry right where
   the value would be, never a dead screen.
4. **Nothing typed is lost.** Back, a crash, a call or signal loss keeps the draft. Back moves one
   step, never out of the flow.
5. **Show money as a sum the customer can read in one glance:** `Items up to ₱500 + Delivery ₱25 +
   Service ₱0`. The same breakdown appears on the review, the tracker and the door.
6. **Riders get one big action per state** and nothing else competes with it. Secondary actions
   (Message, Call, Pin was wrong, Give back) sit in a row of small buttons above it.
7. **Irreversible rider actions are swipes, not taps** ("Confirm & head to drop-off", "Complete"),
   so a phone in a pocket or a shaky hand can't trigger them. Each swipe also has a screen-reader
   action and long-press fallback.
8. **Feedback within 100 ms:** a pressed state and a haptic tick on every primary action, a success
   haptic on a correct code. Motion follows the kit's `motion.tsx` and respects reduced motion.
9. **Accessible by default:** 48 dp minimum targets, kit contrast tokens, text scales to 200%
   without clipping, code digits read one by one by screen readers.
10. **Plain English, short:** strings stay externalized for Cebuano later (PHASE1_LOCKED → UI language).

---

## Design

### 1. Customer: the order stepper

`request.tsx` becomes a 4-step flow inside the same route, with the kit's `StepProgress` in the
header ("1 of 4"). Each step is its own component under `src/features/customer/order/`. The draft
(already persisted today) keeps working across steps. Padeliver keeps its own form for now. The
stepper is built so Padeliver can reuse steps 2 and 4 later.

```
 ┌──────────────────────────────┐
 │ ←  What do you need?   1 of 4│
 │ ━━━━━━━━○──────○──────○      │
 │ RECENT                       │
 │ [Rice 5kg, eggs…] [Pandesal] │  ← recent orders on this phone (chips)
 │ QUICK ADD                    │
 │ [+Rice] [+Eggs] [+Load] …    │  ← existing quick items
 │ ┌──────────────────────────┐ │
 │ │ 1 sack rice (Dinorado)   │ │  ← one item per line
 │ │ 1 tray eggs              │ │
 │ └──────────────────────────┘ │
 │ [📷 Add photo]  ▢ ▢           │  ← up to 3 thumbnails
 │ Budget for items             │
 │ [₱200] [₱500] [₱1,000] [₱___]│
 │ ┌──────────────────────────┐ │
 │ │        Continue          │ │
 └──────────────────────────────┘
```

**Step 1 — What do you need?**
- Multi-line description, "one item per line" placeholder. The category is still inferred from
  the text (today's behaviour) and shown as a small editable chip, not a question.
- **Recent orders:** the last **5** orders' descriptions + budget, kept **on this phone only**
  (AsyncStorage, keyed by user id, cleared on sign-out). A tap fills the description and budget.
  No server change.
- **Add photo:** camera or gallery (the customer's own pictures of the item or a handwritten list
  are fine. Unlike KYC, these don't need to be camera-only). Up to **3**, shrunk and stripped like
  every errand photo (`photo-prep.ts`). Thumbnails with a remove ×. Uploads start right away in the
  background, so step 4 never waits on them.
- Budget presets (existing) plus a custom amount. Continue needs a description **or** a photo, plus
  a budget.

**Step 2 — Where should we bring it?**
- Preselected card: the saved place ("Home · Brgy. Cogon", with its landmark note).
- Two more rows: **"Where I am now"** (one GPS read, then the pin is shown to confirm) and
  **"Choose on map"** (today's pin picker). Other saved places appear as rows when there are more.
- A short "Note for the rider" (gate color, landmark), remembered per place.
- Continue is enabled at once when the saved place exists, so this step is **one tap**.

**Step 3 — Which store?**
Two large choice cards (kit `Choice`):
- **"Rider picks the store"** — default. Subtitle: "Kahit saan, basta tama ang item · Delivery
  ₱X". The fee shown is the zone's `no_store_fee` (decision 1).
- **"I have a store in mind"** — opens the store search / recent stores / pin (ADR-037, F2.7). Until
  F2.7 is built it opens today's store pin picker.
- Payment choice sits here too, as a compact segmented control under the cards: "Rider pays, I pay
  at the door" (default) / "I'll pay the store myself". Today's rules for the new-customer cap and
  `nextPaymentChoice` are kept as they are.
- Continue asks for the quote (once, ADR-036 timing) and moves on immediately. Step 4 shows a
  skeleton until the quote arrives.

**Step 4 — Review**
```
 ┌──────────────────────────────┐
 │ ←  Check your order    4 of 4│
 │ 1 sack rice, 1 tray eggs  Edit│
 │ ▢ ▢  2 photos                │
 │ To: Home · Brgy. Cogon    Edit│
 │ Store: Rider picks        Edit│
 │ Pay: at the door, cash    Edit│
 │ ─────────────────────────────│
 │ Items (up to)        ₱500    │
 │ Delivery              ₱25    │
 │ Service fee            ₱0    │
 │ Promo code         [Add] (F9)│
 │ You pay at most      ₱525    │
 │ ┌──────────────────────────┐ │
 │ │       Find a rider       │ │
 └──────────────────────────────┘
```
- Each row's **Edit** jumps to its step and Continue there comes straight back to Review.
- "You pay at most" uses `doorGoodsCentavos` (so a pay-the-store order shows fees only, as today).
- The promo row is hidden until F9 ships. The layout reserves its place so F9 adds no new screen.
- **Find a rider** calls `create_errand_v2` (unchanged), then attaches the photos (§5), then opens
  the rider step.

**Order again.** Activity and a delivered errand get an **"Order again"** button that opens
**Review** prefilled (same items, place, store choice, payment; photos not copied). It re-quotes on
open. A repeat order is therefore **2 taps**: Order again → Find a rider (→ suki or Fastest).

### 2. Customer: choosing a rider

One screen, three ways in, ordered by speed:

1. **Your suki** (ADR-045, built): a row at the top. One tap sends the job to them.
2. **Fastest rider** (F2.8, ADR-027, when built): the default big button "Send to the nearest
   riders". It shows a 45-second ring, then "Juan accepted" or the fallback to the list.
3. **Choose a rider:** a **map / list toggle**. The map shows the store pin (when there is one),
   the drop-off pin and riders. A rider marker and its card in the bottom sheet highlight together.
   The list stays nearest first (as today), with tier, distance, ★ rating (F7.3), hearts for suki and
   their fee from `quote_rider_fees`.

Privacy: the rider markers use each rider's position **only for riders the server already returns
from `match_riders_nearby` for this errand**, drawn at the same ~250 m snapping as
`nearby_riders_preview`. The customer sees proximity, never a rider's exact spot.

The "only one rider gets the job" guard is the existing one: a pick is a single
`customer_select_rider_v2` call that locks the errand, and Fastest rider's first-accept-wins is
F2.8's server rule (ADR-027). Nothing in this design hands a job to two riders.

### 3. Customer: the tracker and the handoff code

The errand screen becomes one status card plus a timeline (kit `StepProgress`):

`Rider accepted → Buying → On the way → At your door → Done`

- **Buying:** "Juan is buying your items". After the receipt: the receipt photo, the real total and
  the new "You pay" sum, highlighted if it differs from the budget.
- **Handoff code:** from the moment the order is created, the tracker has a small row "Handoff
  code •••• · Show". It is also **saved on the phone**, so the customer can read it with no signal.
  A **Share** button sends "Norte handoff code for your order: 4821" through the phone's share sheet,
  for a family member or the guard who will receive it.
- **At your door** (the rider tapped "I'm here", §4.5): the card takes over the screen:

```
 ┌──────────────────────────────┐
 │   Juan is at your door       │
 │   Give this code to the rider│
 │        4  8  2  1            │  ← very large, high contrast
 │   Pay ₱487                   │
 │   Items ₱462 + Delivery ₱25  │
 │   [View receipt] [Message]   │
 └──────────────────────────────┘
```
- The push for this ("Your rider is at your door. Open Norte for your handoff code.") **never
  contains the code** (push payloads pass through Expo and Google. Same rule as chat, ADR-038).
- **Done:** a receipt screen (items, fees, total paid, drop-off photo), then the existing rating card
  and the suki card. One screen, not three pop-ups.

### 4. Rider: the job, one big action at a time

The active job card (`ActiveJobCard.tsx`) keeps its info and gets a **sticky action bar**: a row of
small secondary buttons (Message · Call · Pin was wrong · Can't do this job) above one primary
swipe or button. The card shows only what the current step needs.

#### 4.1 Incoming job: check before you go

`IncomingJobCard` already shows the customer line (name + "New customer" / "N delivered" + no-shows)
before accepting. It becomes a short **trust panel** at the top:

- name · delivered count · no-shows (red when > 0) · ★ rating once rider → customer ratings exist
  (F7.3 part 2) · "New customer: spend up to ₱300" when capped (F1.11).
- the items, the photos (tap to enlarge), store choice, distance store → drop-off, and **what the
  rider earns** (delivery + service − commission). The earnings use the shared domain functions,
  not math in the screen.
- Accept / Decline with the existing 5-minute ring.

#### 4.2 Confirmed: chat first

After Accept, a dismissible banner: **"Message the customer to confirm before you go."** with two
quick replies already in the chat composer ("Papalit na ko. Sure pa ni?" / "Is this order still
needed?"). The primary action is **"Start shopping"** (`confirmed → purchasing`, unchanged).
This nudges the check and doesn't block it. A rider who knows the suki goes straight on.

#### 4.3 At the store: Done shopping in under 10 seconds

```
 [Done shopping]  →  camera opens  →  keypad sheet         →  swipe
                     (snap receipt)    ┌────────────────┐
                                       │ Total paid     │
                                       │   ₱ 462        │
                                       │ Budget ₱500 ✓  │
                                       │ [1][2][3]      │
                                       │ [4][5][6] …    │
                                       │ »» Confirm & head to drop-off │
                                       └────────────────┘
```

1. **Done shopping** opens the in-app camera at once (`launchCameraAsync`, camera only, as today).
2. After the photo, a **keypad sheet** opens with the grand total focused. It uses a large number
   pad built on the lock screen's `PinPad`, not the system keyboard. Only the total, never line
   items. Under it: "Budget ₱500" with a ✓ or a warning.
3. **Swipe "Confirm & head to drop-off"** → `rider_submit_receipt` (unchanged), which already moves
   `purchasing → in_transit`. There is no separate "heading out" tap.
4. Over 110% of the budget, the swipe becomes **"Ask customer to approve ₱X"** (F6.5, built). Over
   the new-customer cap, the existing confirm appears inside the same sheet.

The rider's location is sent with the receipt (§5). That location is **where the items were bought**,
recorded for disputes. On an "anywhere" order it is the only store record. No extra tap.

The upload runs in the background with the existing `upload-once`. If the signal drops, the sheet
says "Saving… we'll finish when you have signal" and retries, and the rider can't lose the photo.

#### 4.4 On the way

Primary: **"I'm here"**. Secondary: **Open in Maps** (a link to the drop-off pin in the phone's maps
app) plus the usual row. The drop-off photo can still be taken now, as today.

#### 4.5 At the door: arrival, code, photo, complete

1. **"I'm here"** → `rider_arrive_dropoff` with the phone's location. The server accepts it within
   **200 m** of the drop-off pin (`PHASE1_BOGO.dropoffArrivalMeters`). Further away, the app shows
   "You're 450 m from the pin" with **Try again** and **Pin was wrong** (ADR-031, built). Arrival
   records the time and the point, and tells the customer (§3).
2. The card shows **Collect ₱487** (big) with the breakdown, and a **4-box code field** (the existing
   `otp-field`). On the 4th digit it checks the code with the server: a success haptic + green, or
   "Wrong code, 4 tries left".
3. If no drop-off photo yet, the camera opens next (items at the gate / the bag in hand. Avoid
   faces: the copy above the shutter says so).
4. **Swipe "Cash collected · Complete"** → `rider_settle_errand` with the code. Done screen with the
   earnings and the rate-the-customer card (F7.3 part 2).

**No signal at the door.** The rider can type the code and take the photo offline. The app queues
the completion and shows "Waiting for signal to finish". The server checks the code when it
arrives. A wrong code then reopens step 2 with a push to the rider. The code is never checked on the
phone (anti-goals).

#### 4.6 Can't get the code

A **"Can't get the code?"** link sits under the code field. It shows a countdown ("available in
4:12") and opens **5 minutes** after arrival (`PHASE1_BOGO.handoffFallbackWaitMinutes`), or at once
after the code is locked by too many wrong tries. It opens a sheet:

- **"Left with someone else"** (guard, family, receptionist): photo of the handover required + who
  received it (short text) → completes the errand, flagged **Handoff review** for ops.
- **"Customer not here / not answering"**: requires that the rider called or messaged in the app
  first (one of them is logged on this errand), photo of the items still with the rider → the errand
  stays open and is flagged for ops. Ops then cancels with the existing "to settle" case and decides
  `customer_at_fault` (F1.11, built).
- **"Customer refused the order"**: photo + short note → flagged for ops, same path. The abono
  repayment rule is decision 4 (deferred).

Everything here reuses ops tools that exist: the Errands page, the "to settle" cases, customer
suspension.

### 5. Data and RPC summary (for the builder)

Follow `docs/DATABASE.md`, ADR-016 (writes only through `SECURITY DEFINER` RPCs) and the
`new-migration` skill. Proposed shapes, final names to the builder:

**Handoff code (ADR-050)**
> **Amended 2026-12-20 (developer):** keep the drop-off simple, like Angkas or Maxim: "I'm here" + photo + swipe.
> The code is asked for **only on a rider-fronted Pabili whose receipt reaches an ops amount**
> (`payment_settings.handoff_code_min_goods_centavos`, blank = never), not on every errand, and there is no
> on/off switch. Where this section says "the switch", read "the amount". See ADR-050.

- `errand_handoff_codes (errand_id pk, code char(4), wrong_tries smallint, locked_at, created_at)`.
  RLS: **select only for the errand's customer**. No rider, no client writes. Filled by a trigger on
  errand insert from a secure random source (never `random()`).
- `rider_settle_errand(..., p_handoff_code text default null)`: when
  `payment_settings.require_handoff_code` is on, settle needs a matching code, or a fallback flag
  (below). A wrong code increments `wrong_tries` and returns a clean error. **5** wrong tries
  (`PHASE1_BOGO.handoffCodeMaxTries`) lock the code, and only the fallback remains.
- `payment_settings.require_handoff_code boolean default false`. Ops turns it on **after** the app
  build that sends codes is installed by riders. A later migration can remove the switch once every
  build sends codes.

**Arrival (ADR-051)**
- `errands.arrived_dropoff_at timestamptz`, `errands.arrived_dropoff_point geography(Point)`.
- `rider_arrive_dropoff(p_errand_id, p_lng, p_lat)`: rider of the errand, status `in_transit`,
  point within `dropoffArrivalMeters` of the drop-off pin (the point checked like
  `rider_checked_point`). Idempotent: a second call updates nothing. Pushes `rider_arrived` to the
  customer, without the code.
- **No new `ErrandStatus`.** "At your door" = `in_transit` + `arrived_dropoff_at is not null`.
  `errand-transitions.ts`, its tests and the job timeouts stay as they are. The stuck-job rule
  (`stuckJobAfterMinutes`) keeps counting from the status change.

**Fallback**
- `rider_settle_without_code(p_errand_id, p_reason, p_received_by text)` for "Left with someone
  else": needs arrival ≥ 5 min ago (or a locked code) and a drop-off photo. Settles as today and sets
  `errands.handoff_review_at`.
- `rider_flag_handoff_problem(p_errand_id, p_kind, p_note)` for "not here" / "refused": same wait
  rule, needs a call or chat message logged on the errand, sets `handoff_review_at` and the kind. Ops
  sees both on Errands → **Handoff review** and resolves with the tools that exist.

**Where the items were bought**
- `rider_submit_receipt(..., p_lng double precision default null, p_lat ... default null)` stores
  `errands.purchase_point` (checked like rider locations). Optional, so installed builds keep working.

**Item photos (F2.1)**
- Bucket `errand-item-photos` (private). Path `{customer_id}/{errand_id}/{n}.jpg`.
  *Amended when built (PR 4, 2026-12-20): the path is `{customer_id}/{uuid}.jpg`, because uploads start on step 1,
  before the errand exists. At most 10 uploads can wait to be attached per person.*
- `errand_item_photos (errand_id, position 1..3, path, created_at)`, written only by
  `customer_attach_item_photos(p_errand_id, p_paths text[])`: the errand's customer, status
  `awaiting_rider` or `awaiting_confirm`, at most 3. Readable by the customer and by a rider who is
  picked for, offered or assigned to the errand (same rule as `rider_errand_customer`).

**Shared (`@norte/shared`)**
- `PHASE1_BOGO`: `dropoffArrivalMeters: 200`, `handoffFallbackWaitMinutes: 5`,
  `handoffCodeMaxTries: 5`, `itemPhotosMax: 3`, `recentOrdersKept: 5` (+ `PHASE1_LOCKED.md` rows).
- `domain/handoff.ts`: `handoffFallbackOpensAt(arrivedAt)`, `canUseHandoffFallback(...)`,
  `customerDoorView(status, arrivedAt)` (which tracker card to show), `isValidHandoffCodeInput`.
- `domain/recent-orders.ts`: dedupe and cap rules for the phone's recent list (pure functions,
  storage stays in the app).

### 6. Copy (key strings)

| Where | Text |
|-------|------|
| Step titles | What do you need? · Where should we bring it? · Which store? · Check your order |
| Store default | Rider picks the store — Kahit saan, basta tama ang item |
| Review button | Find a rider |
| Rider banner | Message the customer to confirm before you go. |
| Receipt swipe | Confirm & head to drop-off |
| Arrival too far | You're {distance} from the drop-off pin. |
| Customer at door | {Rider} is at your door. Give this code to the rider. |
| Push on arrival | Your rider is at your door. Open Norte for your handoff code. |
| Code wrong | Wrong code. {n} tries left. |
| Fallback link | Can't get the code? (available in {m:ss}) |
| Complete swipe | Cash collected · Complete |

## Tests (ADR-012)

**New**
- Vitest (`@norte/shared`): `handoff.test.ts` (fallback timing, door view per status/arrival, input
  validation), `recent-orders.test.ts` (dedupe, cap of 5, newest first), the new `PHASE1_BOGO` values.
- SQL (`supabase/tests`): `handoff_code` — only the customer can read the code. The rider, other
  customers and anon can't. Correct code settles, wrong code counts, 5 wrong tries lock, a locked
  code refuses even the right digits, the switch off = today's behaviour. `dropoff_arrival` — the
  200 m rule, wrong rider / wrong status refused, idempotent. `handoff_fallback` — refused before 5
  min, refused without a photo, refused for "not here" without a call or message, flags set.
  `item_photos` — max 3, only before a rider accepts, who can read. `permission_matrix` rows for
  every new function.
- App unit tests: the stepper's step validity and "Edit returns to Review", the keypad sheet's
  over-budget swap to "Ask customer to approve", the swipe's accessibility action.
- Maestro flow: order with the stepper → rider receipt fast path → arrival → code → complete.

**Existing tests that stay untouched** (`pnpm check:tests` must still pass): every
`errand-transitions` test (no new status), `proof_of_delivery`, `fare_guards_service_fee`, the door
settlement tests (the code is optional and the switch defaults off), `customer_starter_cap`,
`goods-budget`, `settle-amount`.

**Deliberate change, logged in `docs/team/TEST_CHANGES.md` when it happens:** the later migration
that removes `require_handoff_code` and makes the code mandatory will change the door settlement
tests that settle without a code.

## Build order (each its own PR)

1. **Customer stepper + recent orders + Order again.** App only, no migration. Touches
   `request.tsx`, so coordinate with Dev B first (WORKBOARD).
2. **Rider fast receipt + sticky action bar + swipe.** App only (the optional location param can
   follow in PR 3).
3. **Arrival + handoff code + fallback** (ADR-050/051). Migration, SQL tests, admin Handoff review,
   tracker door card. Ship the app, then ops turns `require_handoff_code` on.
4. **Item photos** (F2.1). Migration + bucket.
5. **Rider map in the picker**, then F2.8 Fastest rider in the same screen.

Then: run `rls-reviewer` on each migration, `pnpm test:db:hosted` before pushing, `/doc-sync` after
each lands.

## Docs to update (when built, not now)

- `docs/DECISIONS.md`: ADR-050 (handoff code: server-checked, never on the rider's phone, switch
  for rollout, 5-try lock, 5-minute fallback) and ADR-051 (arrival as a timestamp within 200 m, no
  new status).
- `docs/PHASE1_LOCKED.md`: rows for the arrival radius, fallback wait, code tries, photos per order.
- `docs/PHASE1_STATUS.md` / `docs/FEATURES.md`: F2.1 (photos, stepper), F2.5 (fast receipt), F2.6 /
  F3.4 (code).
- `docs/DATABASE.md`: the new tables, columns and RPCs.
- `docs/RISK_SCENARIOS.md`: code shared with the wrong person, rider claims arrival from far away,
  customer phone dead, offline completion with a wrong code.
- `docs/PILOT_CHECKLIST.md`: a code-at-door check and a fallback check.

## Left to the builder

- The swipe control: plain `PanResponder` keeps the dependency list as it is. Adding
  `react-native-gesture-handler` + Reanimated (the T3 target stack) is fine if they're installed for
  another reason first.
- Exact layout of the map/list toggle once F2.8's offer screen is designed.
- Whether "Open in Maps" uses a Google Maps URL or the platform `geo:` / `maps:` link.
- Where the queued offline completion lives (AsyncStorage next to the existing upload-once records).
