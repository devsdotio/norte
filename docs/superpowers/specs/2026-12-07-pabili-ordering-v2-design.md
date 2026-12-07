# Pabili ordering v2: Google maps, road distance, store picking, in-errand chat — design

**Date:** 2026-12-07 · **Features:** F3.1 (map), F3.3 (road distance), new store-list feature, F5.5 (chat) · **Phase:** 1 (Bogo)
**Status:** Draft for approval · **Build order:** second (tests → this → rewards)
**Supersedes:** ADR-025 (OpenFreeMap) for the in-app map, and amends ADR-030.

## Why

Norte is meant to work like Angkas Pabili/Padala, without a merchant side for now (it may come later).
Four things get in the way today:

1. **The fee is measured in a straight line**, multiplied by the zone's road factor of 1.3
   (ADR-025). The developer wants the distance measured along the road.
2. **Placing the store pin is a hassle.** The customer drags a map pin to the store on every order, and
   a hand-dragged pin is also the least accurate input to the fee.
3. **Items are sometimes not available** at the store, and today the rider and customer can't talk in
   the app (F5.5 ⬜).
4. **The map.** The developer wants the same kind of map Angkas and Move It use, i.e. Google's
   (Grab now runs its own GrabMaps). It also has to be a Google map: Google's terms forbid showing
   Places search results on a non-Google map
   ([Maps Service Terms](https://cloud.google.com/maps-platform/terms/maps-service-terms/index-20240522)),
   so store search needs a Google map.

What other apps do, from public pages (2026-12-07):

- Angkas Pabili: store as pick-up and the customer as drop-off, a distance-based fee plus a small Pabili
  fee, cash only.
- Grab and Move It: show the fare up front, calculated by distance, and forbid riders from collecting
  anything different from the app.

Locking the fee at booking already stops riders from taking longer routes to raise the charge. Norte
does this today (ADR-026); this design makes the locked distance a real road distance.

## Goals

1. The locked delivery fee uses **road distance** from Google Routes when it can, and today's
   estimate when it can't.
2. **Google costs stay small and capped**: no paid call without a customer action that needs it,
   no repeats for the same trip, monthly limits set by ops, and a free fallback for each paid piece.
3. The default Pabili needs **no store at all** ("anywhere, as long as the item is right").
4. When a specific store matters, picking it is a search, not a drag. Dragging only corrects a pin.
5. The store list grows from what customers add, with ops checking it, and can become the merchant
   table later.
6. When an item isn't available, the rider and customer settle it in an in-app chat on the errand.

## Non-goals

- Traffic-aware fares, time-based fares, surge.
- A drawn route line, in-app turn-by-turn, or tracking the rider's path for billing.
- Merchant accounts, menus, store-side ordering (Phase 2+, `docs/MODULES.md`).
- Re-quoting the fee in the middle of an errand.
- Chat before the rider has accepted; voice calls in the app.
- A native map SDK or leaving Expo Go. The map stays inside the existing WebView (ADR-025's reason
  for that still holds).

## Anti-goals

- **The fee changing after the customer has confirmed it.** The road fee is shown and confirmed
  before a rider is picked, then locked (ADR-026).
- **Ordering breaks when Google is down or over a limit.** Every paid piece has a free fallback.
- **A Google bill nobody expected.**
- A store only one customer knows showing up for everyone before ops has checked it.
- The client sending a distance or fee (ADR-016).
- A rider ending a job "penalty-free" without the customer agreeing.

## Approaches considered

| Question | Options | Decision |
|----------|---------|----------|
| Road distance | **Google Routes** · self-hosted OSRM (₱300–600/month server, OSM data, we maintain it) | **Google Routes** with cost cuts (developer, 2026-12-07); OSRM stays the fallback plan if costs grow |
| When to look up | on every pin change · **once, at Continue** · never above the estimate | **Once at Continue; the customer sees and confirms the real fee** (developer) |
| Map | keep OpenFreeMap · Google map only for store search · **Google map in the whole app** | **Whole app on Google, optimised for cost** (developer) |
| Store input | drag pin only · recents only · **"anywhere" default + Norte list + recents + Google search** | **"Anywhere" first, then search** (developer) |
| Out of stock | per-order choice + structured card · **chat** | **Chat** (developer) |

## Design

### 1. The map: Google, inside the existing WebView

- The map component already renders MapLibre inside `react-native-webview` (no native SDK, works
  in Expo Go). It switches to the **Google Maps JavaScript API** in that same WebView, on mobile
  (customer and rider) and web-admin. `MapsProvider` in `@norte/shared` stays the seam.
- **The browser key** is restricted to Norte's app and admin origins and to the Maps JavaScript and
  Places APIs. Server-side calls (Routes, Places) use a separate key held only by Edge Functions.
- **Cost rules (each map load is billed after Google's monthly free amount):**
  - A map appears **only where a pin is placed or checked**: the order form's pin step, the store pin
    check, and the rider's active job. Activity lists, job cards, receipts and history show text, no
    map.
  - **One load per screen visit.** The WebView is kept mounted while the screen is open; pins and
    camera move through messages, never by reloading the page.
  - **Riders navigate with "Open in Google Maps"**, a free deep link to the Maps app with the
    destination, instead of a live in-app map.
  - **Web-admin** loads a map only when ops opens an errand or a store to review.
  - **Monthly map-load limit** set by ops. The app reports each load through a small RPC that counts
    it per month. Past the limit the component falls back to **OpenFreeMap** (the current style, free)
    and Google store search is turned off, so no Google content appears on a non-Google map. Ordering
    keeps working.
- **Attribution:** Google's own logo and terms links on the map; "Powered by Google" on search results.

### 2. Road distance from Google Routes

- **Where it runs:** a new Edge Function `road-quote`. The app never calls Routes directly.
- **Flow:**
  1. While the customer places pins, the app calls `quote_delivery` as today and gets an
     **estimate** (`distance_source = 'estimate'`), shown as **"about ₱X"**. No Google call.
  2. On **Continue**, the app calls `road-quote` with that quote id. The function:
     - checks the caller owns the quote, and the quote is fresh, unused and a customer quote
       (`rider_id is null`);
     - checks the zone's model is priced by distance;
     - looks in the route cache, otherwise asks **Routes `computeRoutes`** (`TWO_WHEELER` where
       available, otherwise `DRIVE`; distance field only; short timeout);
     - calls a new service-role RPC `apply_road_distance(p_quote_id, p_meters, p_source)`. The RPC
       re-prices through `fare_for_distance()` on the quote's own fare version, updates
       `distance_meters`, `distance_source` and `fee_centavos`, and resets `expires_at`.
  3. The app shows **"Delivery fee: ₱70 (road distance)"**, with the estimate struck through when it
     changed. The customer confirms it before picking a rider. There is no cap on the change; the
     customer always sees it before committing.
  4. `create_errand_v2` is unchanged and still copies the locked quote.
- **When the road distance changes which rule applies:**
  - **Road distance over the zone maximum:** the quote is refused with "This trip is too long for
    Norte by road." The customer can't order it. The estimate is not used as a way round this.
  - **The 150 m minimum** stays a straight-line pin check (ADR-031).
- **No Google call** when:
  - the zone is `flat` (the estimate still enforces the maximum distance);
  - the pins are under 150 m apart;
  - the order is "anywhere" (no store pin; `no_store_fee`).
- **Rider leg** (`rider_store_dropoff` zones): the store → drop-off part comes from the customer's
  road quote. **The rider → store leg stays the estimate**, because the rider is moving and a lookup
  per rider would cost the most for the least accuracy. `quote_rider_fees` and
  `customer_select_rider_v2` keep their current one-step pick, with no new confirm step.
- **Cache:** a new table `route_distance_cache`. Its key is (origin and destination rounded to about
  50 m, travel mode); it stores meters, the source and when it was fetched. Hits within the cache
  lifetime skip Google. **The lifetime follows Google's terms:** the builder confirms what Routes
  allows. If 30 days isn't allowed, the cache lives only as long as the quote does.
- **Limits:**
  - a monthly Routes limit set by ops;
  - **per customer**, `road-quote` shares the quote rate limit (`assert_quote_rate`, 30 an hour),
    and repeated Continue taps on the same quote reuse its result.
  - At a limit, and on any Google error or timeout, the quote keeps the estimate and is marked so ops
    sees how often it happens.
- **Terms check (builder, before building):** confirm the Routes terms allow using the distance for
  pricing. With the whole app on Google maps, display is no longer an issue.

### 3. Picking the store

- The Pabili form asks **"Saan bibili?"** ("Where to buy?") with two choices:
  1. **"Kahit saan, basta tama ang item"** ("Anywhere, as long as the item is right"). This is the
     default. There's no store pin; the zone's `no_store_fee` applies, and the rider buys within the
     zone's set distance of the drop-off (as today).
  2. **"Specific na tindahan"** ("A specific store"), which opens the search.
- **New table `stores`**, the seed of a merchant table later. Columns:
  - id, zone, name, category, location, landmark/notes, optional hours;
  - `status` (`listed` | `pending` | `hidden`);
  - `source` (`ops` | `customer` | `google`), `google_place_id` (nullable);
  - created by, checked by and when.
  RLS lets any signed-in user read `listed` stores in their zone, and their own `pending` ones.
  Writes go only through RPCs.
- **The search box**:
  1. Shows **recent stores** first (the stores on the customer's last delivered errands).
  2. Typing searches recents and `listed` stores, plus the customer's own `pending` ones, by name and
     category. This is a free database search.
  3. When nothing fits, a **"Search Google Maps"** button calls Places (Autocomplete with a session
     token, so one search session is billed once) through an Edge Function `place-search`. It only
     runs after 3+ typed characters, and is limited per customer (default 20 searches a day) and per
     month by ops.
  4. The picked result shows on the Google map with **"Is the pin right? Drag to fix."**
  5. Dropping a pin by hand with a typed name stays as the last resort.
- **A store a customer adds** (from Google or by hand) becomes `pending`. It is usable for that
  customer straight away, and it appears in a web-admin **New stores** queue. Ops lists it (fixing the
  name or pin), merges it into an existing store, or hides it. Only `listed` stores show to other
  customers.
- **What Norte stores from Google:** `google_place_id` (allowed to cache), plus the name and pin the
  customer confirmed or ops checked. Not Google's address text. The builder confirms this against the
  Places terms, and `docs/COMPLIANCE.md` records it.
- Errands get a nullable `store_id`. The free-text name and pin stay for hand-dropped stores.

### 4. In-errand chat (F5.5), and how out-of-stock items are handled

- **One thread per errand.** It opens when the rider **accepts** (the errand leaves
  `awaiting_confirm`), so a declined or timed-out pick never has a thread. It becomes read-only when
  the errand is delivered or cancelled.
- **Who can read it:** the customer, the errand's rider, and ops (web-admin, for disputes). Phone
  numbers are not shown in the chat.
- **Messages:** text, and photos from the in-app camera. Photos go to a private bucket, like receipts.
  Stored on `errand_messages` (errand, sender, body, photo path, created, read-at). Inserts go only
  through an RPC that checks the sender is the errand's customer or rider and the thread is open.
  Sending is rate-limited per sender.
- **Out of stock:** when the rider reaches the store and an item isn't there, they message the
  customer. They agree in chat: a substitute (the rider sends a photo), skip the item, or another
  store. A quick-reply chip fills **"Wala dito ang ___. Palitan, skip, o ibang tindahan?"** ("___
  isn't here. Replace it, skip it, or try another store?"). There is no per-order setting and no
  structured card.
- **Another store:** the fee stays as quoted.
- **Cancelled by agreement (item not available):**
  - The rider can **ask** for it from the job screen while the errand is shopping and **no receipt has
    been submitted**.
  - The customer must **confirm** in the app ("Yes, cancel"). The rider can't end it alone.
  - On confirm, the errand is cancelled with the reason `item_unavailable_agreed`. The float hold and
    the commission-credit hold are both **released** (ADR-009/028). There's no cancel case, and it
    isn't counted against the customer.
  - It is recorded on the rider too, so ops can spot a rider using it to drop jobs.
  - After a receipt exists, the existing cancel-case flow applies.
- **Alerts:** a new message triggers an in-app banner. When push (F5.6 part 2) exists, it also sends a
  push notification.
- **Safety:** a Report button on any message, sent to an ops queue with the thread. Ops can suspend
  either side through the existing suspension paths (ADR-033 for customers, ADR-018 for riders).
- **Realtime:** one channel per errand thread, with a unique topic per subscription. This follows the
  PR 31 fix in `use-live-errands.ts`, where reusing a topic crashed. The thread reloads when the app
  returns to the foreground.

## Data and RPC summary (for the builder)

- **Tables:**
  - `route_distance_cache`;
  - monthly usage counters (map loads, Routes, Places) and their limits, ops-set on the settings row;
  - `stores`, `errands.store_id`;
  - `errand_messages`, a chat photo bucket, message reports;
  - `rider_cancel_requests` (or columns on errands) for cancel by agreement.
- **RPCs and functions:**
  - `apply_road_distance` (service role), `record_map_load`;
  - `customer_add_store`, `admin_review_store`;
  - `send_errand_message`, `report_errand_message`, `admin_errand_messages`;
  - `rider_request_cancel_unavailable`, `customer_confirm_cancel_unavailable`.
- **Edge Functions:** `road-quote`, `place-search`.
- **Mobile and admin:** the map component switches to Google Maps JS with an OpenFreeMap fallback.
- Every new function and table is added to the permission matrix (test-hardening design).

## Tests (ADR-012)

- **SQL:**
  - `apply_road_distance` re-prices on the quote's fare version, refuses used, expired and rider
    quotes and non-service callers, and refuses over the maximum;
  - limits and fallbacks;
  - store visibility (`listed` vs own `pending`);
  - chat insert rules (only the two people on the errand, only while open);
  - cancel by agreement needs the customer's confirm, only before a receipt, and releases both holds.
- **Edge Functions:** Google timeout, error and over-limit fall back to the estimate; cache hits make
  no Google call; ownership is checked; the per-customer Places limit holds.
- **Shared:** pin rounding for the cache key; "does this zone need a lookup".
- **Mobile:** the map falls back to OpenFreeMap when told the limit is reached.
- **E2E (Maestro):**
  - an "anywhere" order;
  - an order from a listed store;
  - an order from a Google-found store;
  - chat about an unavailable item, then cancel by agreement.

## Docs to update

- `docs/DECISIONS.md`: new ADRs:
  - Google maps for the app, superseding ADR-025's map part, with the cost rules;
  - road distance with cost cuts, amending ADR-030;
  - the store list and search;
  - in-errand chat, out of stock, and cancel by agreement.
- `docs/FEATURES.md` + `docs/PHASE1_STATUS.md`: F3.1 map change and F3.3 road distance planned; a
  new store-list feature; F5.5 planned.
- `docs/PHASE1_LOCKED.md`: default monthly limits, the per-customer Places limit, the cache rounding.
- `docs/DATABASE.md`: the planned tables.
- `docs/MODULES.md`: `stores` as the merchant seed.
- `docs/COMPLIANCE.md`: the Google terms outcome; chat retention and who can read it.
- `docs/RISK_SCENARIOS.md`: rows for Google failing or over a limit, chat misuse, and cancel by
  agreement misuse.
- README env section: the two Google keys (browser and server) and where each lives.

## Left to the builder

- Exact pin rounding and the cache key format.
- Screen layout of the store choice, search, fee confirmation and chat, following the mobile kit.
- Store categories (start with a short fixed list ops can extend).
- Default numbers for the monthly limits. Start from Google's free monthly amounts and record them
  in `PHASE1_LOCKED.md`.
