# Pasakay (passenger rides): design

**Date:** 2026-12-30 · **Status:** waiting for approval · **Size:** project, in three parts · **Feature IDs:** F4.1, F4.4, F4.5, plus a new F4.6 (terminal queue)

## Why

Norte wants to carry passengers as well as run errands, starting with **tricycles and motorcycles**
in Bogo and the 4th District.
- **Drivers get:** bookings from passengers they can't reach today, fewer empty return trips,
  Pabili and Padeliver jobs between rides, repeat (suki) passengers, no haggling over fares, and a
  record of every trip.
- **Norte gets:** commission income from rides through the same prepaid rider credit it uses now.

Pasakay has to be **legal before it's live**.
- Motorcycle taxis need LTFRB authorisation, and LTFRB isn't admitting new platforms.
- Tricycles are franchised by each city or town (MTOP), and their drivers belong to a TODA.

(`LAUNCH_REQUIREMENTS.md` §7, L7.1–L7.11.) So it's built **switched off for each ride type in
each zone**, and ops switch it on only once that type's permits are in place.

## Goals

- **Ride types:** a passenger books a **tricycle** or **motorcycle** ride from a pickup pin to a
  drop-off pin.
- **Fare:** the official fare. The tricycle fare follows the city ordinance, and the motorcycle fare
  follows LTFRB's rate. Ops enter both in the admin.
- **Getting a driver:**
  - At a tricycle terminal, the booking goes to the **next driver in that terminal's queue**.
  - Away from terminals, the passenger chooses **Fastest rider** or **Pick my rider**, as today.
  - Motorcycles have no terminals, so they always use Fastest rider or Pick my rider.
- **Who can drive:** only drivers whose **ride permits** for that type are approved and not expired.
  Tricycle drivers must also be inside their franchise zone.
- **The trip:** going to pickup → arrived (the passenger gets an alert) → the passenger gives a
  **boarding PIN** → on trip → dropped off. Problem reports and ratings work as they do for errands.
- **Money:** the passenger pays the driver cash. Norte takes its commission from the driver's
  prepaid credit, at a **separate rate for each ride type** (default 12%, can be 0%).
- **Look:** the UI uses the same kit, screens and patterns as Padeliver.
- **Tests:** shared rules (Vitest, with property tests for fare math), RPCs and RLS (pgTAP),
  two-caller races (`scripts/e2e/races.mjs`), mobile `src/lib` helpers, and admin flows.

## Non-goals

- **Barkada** (group rides, F4.2), cars (TNVS), pedicabs and e-trikes.
- Card or e-wallet payment for rides, and a booking fee charged to the passenger.
- Scheduled rides booked for later.
- Tracking passengers who walk up to a terminal without the app.
- Any change to how Pabili and Padeliver work.

## Anti-goals (a failure even if it works)

- Pasakay can be used in a zone where ops haven't switched it on.
- A driver with an expired or unapproved permit gets a ride.
- The passenger is charged anything other than the official fare from the fare table.
- Ride code changes the errand money rules (float, receipts, budget). Errand tests must not change.
- A TODA queue that a driver can jump, or that loses their place when they decline.

## Constraints

- **Project rules:**
  - Phase 1 is Pabili and Padeliver only (AGENTS.md rule 6), and passenger permits are a Phase 2
    gate (`BLUEPRINT_ALIGNMENT.md` K3).
  - **This design needs an ADR that both developers accept before Part 1 is merged.** Part 1
    drafts it.
- **Money and trust rules:**
  - Money is `bigint` centavos.
  - Every trust or money change goes through `SECURITY DEFINER` RPCs (ADR-016).
  - Every new table has RLS.
  - Float and commission credit stay separate (ADR-009/028). Rides use no float.
- **Shared code:**
  - Domain rules live in `@norte/shared`.
  - Values come from `PHASE1_BOGO` or the database, never magic numbers in the UI.
- **What can be reused:**
  - Already keyed by `job_kind` + `job_id`, with `'errand'` the only allowed value today:
    `job_offers`, `job_offer_rounds`, `job_proofs`, `rider_credit_ledger`. These get `'ride'` added.
  - Tied to errands today: `delivery_quotes`, `errand_handoff_codes`, problem reports and ratings.
    Rides get their own equivalents, or the errand ones are extended carefully. The plan decides
    which for each.
- **Scale and live updates:** Realtime goes through the private Broadcast channel (ADR-067). The
  terminal queue must not poll faster than rider position polling (`SCALABILITY.md`).

## Approaches

| | What | Trade-off |
|---|---|---|
| **A (chosen)** | Rides are their own job type: a `rides` table plugged into the shared offers, proofs and credit tables as `job_kind = 'ride'` | More work at first. Errand rules can't leak into rides, and this is the path `MODULES.md` planned |
| B | Rides as a third errand kind in `errands` | Faster, but every errand rule (float, receipts, budget, seller proof) would need a "not for rides" exception, with a high risk of breaking working code |
| C | A separate module with its own offers and credit | Duplicates what exists; `MODULES.md` forbids it |

The developer picked A on 2026-12-30.

## Decided with the developer

1. **Ride types:** tricycle and motorcycle, both in v1, each with its own switch per zone (off by default).
2. **Permits** the driver uploads, reviewed by admin, each with an expiry date. An expired permit removes the driver from that ride type automatically.

   | Tricycle | Motorcycle taxi |
   |---|---|
   | Operator authorisation, if the driver doesn't own the unit (see 11) | — |
   | MTOP (operator's permit) + franchise zone | Proof of rider registration under Norte's LTFRB authorisation |
   | TODA membership certificate | Professional driver's licence |
   | LTO OR/CR for the tricycle | LTO OR/CR for the motorcycle |
   | Professional driver's licence | Spare passenger helmet (photo) |
   | Passenger insurance (PPAI) certificate | Passenger insurance (PPAI) certificate |

   These come on top of the identity KYC riders already pass. The motorcycle type also needs Norte's own platform authorisation: a zone setting ops tick only once it exists.
3. **Fare:** the official fare table, entered by ops for each ride type and zone.
   - **Motorcycle:** a base fare for the first N km plus a rate per km after.
   - **Tricycle:** a regular fare per passenger, plus an optional special-trip fare (the whole tricycle).
   - Both carry the date of the ordinance or circular they come from.
4. **Commission:** taken from the driver's credit, with a rate set for each ride type (default 12%; 0% allowed for a free start).
5. **Dispatch:** A at terminals; B (Fastest rider) and C (Pick my rider) away from terminals; motorcycles always B or C.
6. **Terminal queue:**
   - **Setup:** ops create terminals (name, pin, radius, TODA, zone).
   - **Joining:** an online tricycle driver inside the radius taps "Join queue". Their place is set by the time they joined, and they see their number.
   - **Leaving:** going outside the radius, going offline or taking any job removes the driver; on return they join at the back.
   - **Offers:** a booking whose pickup is inside a terminal's radius is offered to #1 only, with the Fastest rider timer. A decline or timeout moves it to #2; whoever declines keeps their place. If the queue runs out, it falls back to nearby drivers (B).
7. **Passengers:** a tricycle carries 1 up to the permit's limit; a motorcycle carries exactly 1.
8. **Parts, each with its own plan and PR, usable on its own:**
   - **Part 1, foundations:** ride types, zone switches, ride permits (upload, admin review, expiry), fare tables and commission rates in the admin, the ADR, and shared fare rules.
   - **Part 2, booking and trip:** booking, fare quote, Fastest rider and Pick my rider for rides, the trip steps with the boarding PIN, cash, commission at completion, cancellation, problem reports and ratings, customer and driver screens.
   - **Part 3, terminal queue:** terminals in the admin, join and leave the queue, offers in queue order, fall back to nearby drivers.

9. **Discounts (decided 2026-12-30):** seniors, PWDs and students get 20% off by law (RA 9994,
   RA 10754, RA 11314). The passenger ticks their category when booking, and the driver checks
   their ID at pickup. The fare and Norte's commission are both computed on the **discounted**
   fare. The discount percentage is a setting, not hard-coded.
10. **One booking holds the tricycle (decided 2026-12-30).** No pooling. The passenger chooses
    **regular** (fare per passenger × passengers) or **special trip** (the whole-tricycle fare)
    when booking. No other booking joins that trip.
11. **Drivers who rent their unit are allowed (decided 2026-12-30).** The driver uploads the
    operator's MTOP and OR/CR plus a signed **operator authorisation**. It's one permit set per
    driver, with no operator or vehicle record. So the tricycle permit list gains "operator
    authorisation (if not the owner)".

### Calls made in this design (the developer can change them)

- **Fare shape:** the ride fare table supports the same shapes as `zone_fare_config` (flat,
  per km, bands), so ops can copy whatever the ordinance says. A tricycle fare is charged per
  passenger for regular trips.
- **Franchise zone = the driver's town** (one `service_zones` row) in v1. The pickup must be in
  that zone; drop-off rules follow zone limits as for errands.
- **Eligibility comes only from approved, unexpired permits for that type,** so one person can
  hold both types. Riders without ride permits keep doing errands exactly as now. A tricycle
  driver in a queue still sees errand jobs, and accepting one drops them from the queue.
- **Merging:** each part merges to `staging` switched off, and only after both developers accept
  the ADR. That ADR is drafted in Part 1 and also updates AGENTS.md rule 6 and
  `BLUEPRINT_ALIGNMENT.md` K3.

## Left to the builder (the plan settles these)

- Exact table and RPC names, statuses and their transitions. The errand status names are the pattern to follow.
- Whether ride problem reports and ratings get their own tables or the errand ones gain a `job_kind`.
- How commission is held and charged. Follow the errand pattern: hold at accept, charge at completion, release on cancel.
- Cancellation rules: the passenger cancels before pickup with no fee, the driver hands back, and a no-show timeout. Follow the errand rules and don't add fees.
- Where ride screens live (`apps/mobile/src/modules/rides/` per `MODULES.md`) and which kit components they reuse.
- How the Services and Home screens show Pasakay when it's switched off in a zone. Today it shows as "Phase 2" and can't be booked.
- Admin pages: a Rides tab under Errands, or a separate Rides section.

## Risks

- **Legal:** nothing here makes rides legal. Ops switch a type on only after permits (L7.x) and the lawyer's answers.
- **TODA pushback:** that's why there's a queue and a commission rate that can be 0%. Talk to a Bogo TODA before Part 3.
- **Scope:** this is large. Each part ends usable and tested, and the errand test suite must stay green throughout.
