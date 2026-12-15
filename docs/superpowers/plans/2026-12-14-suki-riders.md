# Suki riders: save a rider, book them directly — plan

**Status:** built on `xyp-frontend` 2026-12-14 (ADR-045 accepted); migration on hosted 2026-12-14.
**Proposed ID:** F9.5 (new row), and ADR-045, which amends how ADR-039 defines suki.
**Builds on:** ADR-008 / ADR-027 (Pick my rider), ADR-016 (RPC-only writes), ADR-039 (rewards: suki),
ADR-040 (ratings, built 2026-12-14).

## 1. What the user asked for

A customer who likes a rider marks them as their **suki**. Next time, they book that rider
directly instead of choosing from the list.

## 2. What the repo says today

| Source | What it says | Effect on this plan |
|--------|--------------|---------------------|
| `PRODUCT.md`, ADR-027 | "Pick a rider you know and trust (your *suki*)" is Norte's selling point | Agrees. Suki is the reason Pick my rider exists |
| ADR-039, rewards spec §2 | Suki is **automatic**: 3+ counted errands with a rider (or signing up with the rider's referral code) lists that rider first in the customer's picker | **Changed** (developer, 2026-12-14): 3 delivered errands with a rider now **unlocks** suki; the customer still decides, and suki never ranks the rider list. ADR-045 |
| `PHASE1_LOCKED.md` | "suki at **3** counted errands" | **Kept as the unlock:** a customer can make a rider their suki after 3 delivered errands together |
| `match_riders_nearby` | Already lists riders **nearest first** (`order by distance_meters`), measured from the store pin when there is one, else the drop-off, else the phone's GPS | Stays the way riders are suggested (developer: by location, not errand count). See §8 on which point to measure from |
| WORKBOARD | F9.1–F9.4 (suki priority is in F9.2) are **claimed by Dev A** (Rendyll) under "Rewards and ratings" | **Needs Rendyll's OK**, as with F7.3 |
| `RiderPicker.tsx`, `match_riders_nearby` | Riders are shown **without names**: vehicle tier, distance, ★ rating. Names ("F2.2 show rider name/avatar") are a WORKBOARD to-do | **Blocker.** A customer can't recognise a suki without a name. §4.2 fixes this for suki only |
| `customer_select_rider` | Checks the rider is approved, online, in the zone, takes this service, float and commission credit cover the job, has no active job; locks presence so two customers can't both win | Booking a suki **reuses it unchanged**. No new trust rule |
| Errand flow | `create_errand_v2` → status `awaiting_rider` → picker → `customer_select_rider` → rider confirms in the confirm window; a decline or timeout goes back to the picker | Direct booking = create + select in one tap. The fallback already exists |
| Fare basis | `store_to_dropoff`: one fee for every rider. `rider_store_dropoff`: each rider gets their own quote (`quote_rider_fees`) once the errand exists | One tap works on the first; the second needs a confirm step showing the suki's fee (§5.3) |

## 3. Design principles

1. **The customer chooses.** Suki is a preference the customer sets, not a reward handed out by the
   server. 3 errands together only **unlock** the choice; nothing makes, suggests or ranks a suki.
2. **Riders are suggested by location.** The rider list is nearest first, for everyone. A suki is not
   moved up the list; the customer books them from their own suki row instead.
3. **Only riders you know.** You can make a rider your suki after **3 delivered errands** with them
   (developer, 2026-12-14). Nobody can look up or target a rider they have never met, and one good
   errand isn't enough to pin a rider down.
4. **Direct booking never skips a safety check.** The server still runs every `customer_select_rider`
   check. If the suki can't take the job, the customer falls back to the list and their order is kept.
5. **Respect the rider's privacy.** A customer sees a suki's short name, tier, rating and one of three
   states: *Available*, *Busy*, *Offline*. Never a location, and never for riders outside the list.
6. **No new money rules.** Fees, float, commission and caps all stay the same.

## 4. Product decisions (ADR-045, proposed)

### 4.1 How a rider becomes a suki

- **Unlocked at 3 errands, then the customer's choice.** Once 3 errands with Juan were delivered,
  "Make Juan D. your suki" appears:
  - on the delivered errand, under the rating card (after a rating of 4–5 stars, or with no rating yet);
  - on a delivered errand in Activity;
  - as a heart toggle on a rider in the picker who has delivered 3 errands to this customer.
- **Before the unlock:** on errands 1 and 2 the delivered card shows one quiet line, "2 more errands with
  Juan to make him your suki" (then "1 more…"). No button, no prompt, nothing on the 3rd beyond the
  button appearing.
- **No automatic suki and no ranking.** ADR-039's "listed first" part and the "suki priority" rider
  reward (F9.2) are dropped; the 3-errand number is kept as the unlock.
- **Which errands count:** delivered errands for now. When counted errands exist (F9.4: drop-off photo,
  goods ≥ ₱50, at most 2 a day per customer–rider pair), switch to counted ones, so 3 quick fake errands
  can't unlock it. A suki already saved stays.
- **Referral (F9.3):** signing up with a rider's code no longer makes that rider a suki. The customer
  can make them one after 3 errands together, like anyone else.
- **Limits:**
  - at most **10** sukis per customer (`RATINGS`-style constant `SUKI.maxPerCustomer`);
  - a customer removes a suki at any time;
  - a rating of 1–2 stars on a suki's errand asks "Keep Juan as your suki?". It never removes the suki
    by itself.

### 4.2 What the customer sees about a suki

- **Short name:** first name + last initial ("Juan D."), from the verified `rider_identities` (so it
  can't be made up). This shows only in the suki list and on errands that rider delivered to or is
  doing for this customer. The anonymous picker for strangers stays as it is (F2.2 decides that
  separately).
- **No nickname.** A private nickname was built, then dropped by the developer (2026-12-14, migration
  `20251216090000`). Removing a suki is behind a press-and-hold on its card in Your suki.
- **Why the real name stays (privacy and safety, RA 10173):**
  - At the door the customer must be able to check that the person is the rider Norte sent. A nickname
    the customer typed can't do that; the verified name can.
  - Showing "Juan D." to a customer the rider is serving is a clear purpose and the least data that
    works (no full name, phone, address or location), the same rule the app already uses the other way
    (customer names go only to the assigned rider, `COMPLIANCE.md`).
  - Riders must be told: the rider privacy notice (KYC consent, `KYC_CONSENT_VERSION`) gets a line that
    their first name and last initial are shown to customers they serve and to customers who saved them
    as suki. Bump the version; existing riders see the new notice once.
  - The nickname is still personal data about the rider (it's tied to their account), so it stays
    private, short and deletable. Hiding it from the rider avoids rude or harassing nicknames reaching
    them.
  - Not legal advice: the final notice text goes through the same RA 10173 review that is already a
    pilot-launch blocker for the customer notice.
- Vehicle tier, ★ average (same 5-rating minimum and 1-day lag as ADR-040), and "8 errands together".
- **Availability**, computed on the server and never a position:
  - *Available*: online, approved, fresh location, no active job;
  - *Busy*: online with an active job;
  - *Offline*: everything else.
- No phone number. Chat stays inside an errand (ADR-038).

### 4.3 Does the rider know?

**Recommended: yes, on the job.** The incoming request shows a "Your suki customer" tag, so the rider
knows a regular picked them by name. The rider can't see the customer's full suki list or who removed
them. Riders can't refuse to be someone's suki; they can decline a job as they do today.

### 4.4 When the suki can't take the job

| Case | What happens |
|------|--------------|
| Suki *Offline* or *Busy* when the customer opens Home | Their chip is greyed, "Offline" / "On a job". Tapping it says "Juan isn't available right now" and offers **Pick another rider** |
| Suki goes offline between opening the form and tapping Create | The errand is created, the select fails, the customer lands on the picker with "Juan just went offline. Pick another rider." The order is kept |
| Suki declines or the confirm window runs out | Same as today: back to the picker, with "Juan couldn't take this one" |
| Float or credit doesn't cover the job | The server refuses (as today). The message doesn't say why: "Juan can't take this errand right now" |

**Out of scope:** "wait for my suki" queues, booking for later, and a suki who is offline getting a
push to come online. All need Fastest rider / offers (F2.8) first.

## 5. UX

### 5.1 Home

A **"Your suki"** row above the service buttons (hidden when the list is empty):

```
Your suki                                   Manage
[ (bike) Juan D.  ★4.9  ● Available ] [ (moto) Ana R.  ● On a job ] ...
```

- Horizontal chips, 44 pt tall. Available ones first, then on a job, then offline.
- Tapping an available suki opens the request form with that rider pinned (§5.2).
- Empty state the first time a rider qualifies: a one-line hint "Like a rider? Make them your suki to
  book them again in one tap."

### 5.2 Request form with a suki pinned

- A rider row at the top of the form: "Rider: Juan D. · your suki", with **Change** (unpins, back to
  the normal flow).
- The bottom button says **"Send to Juan · ₱915"** instead of "Create request".
- On tap: create the errand, then select Juan (§6.3). The customer sees the usual tracker with
  "Waiting for Juan to confirm".

### 5.3 Rider-based fares

When the zone uses `rider_store_dropoff`, each rider's fee is known only once the errand exists. The request is
created and the rider list shows, with the suki marked by a heart and their own fee, to pick in one more tap.
On `store_to_dropoff` (Bogo today) it's one tap.

### 5.4 Marking and managing

- **Make suki** button: outline + heart, turns filled "Your suki ♥". Light haptic only on success
  (haptics are for outcomes).
- **Manage** screen (from Home and Profile): list of sukis with state, "8 errands together",
  **Remove** (confirm: "Remove Juan from your suki? You can add him again after your next errand
  together.").
- **Picker:** nearest first for everyone, unchanged. A suki keeps its place by distance but shows a
  heart and their short name; other riders stay anonymous.
- **Activity:** a heart next to errands delivered by a suki.

### 5.5 Copy (plain, Taglish-friendly)

"Your suki", "Make Juan your suki", "Send to Juan", "Juan isn't available right now",
"Pick another rider", "8 errands together". No "favourite" anywhere: suki is the word customers
already use.

## 6. Backend (one migration, `20251215090000_customer_sukis.sql`)

### 6.1 Table

```sql
create table public.customer_sukis (
  customer_id uuid not null references public.profiles(id) on delete cascade,
  rider_id    uuid not null references public.profiles(id) on delete cascade,
  nickname    text check (nickname is null or char_length(nickname) between 1 and 30),
  created_at  timestamptz not null default now(),
  primary key (customer_id, rider_id),
  check (customer_id <> rider_id)
);
create index customer_sukis_rider_idx on public.customer_sukis (rider_id);
```

- RLS on. Select policy: `customer_id = (select auth.uid())`. No insert, update or delete grants to
  clients (ADR-016). Riders read nothing from it directly.

### 6.2 RPCs (all `security definer`, `search_path = ''`)

| RPC | Does | Checks |
|-----|------|--------|
| `set_suki(p_rider_id uuid, p_on boolean)` | adds (`on conflict do nothing`) or removes | caller is a customer; **3+ delivered errands** between them (`SUKI.minErrandsTogether`; removing needs no check); cap of 10 counted under a lock on the customer's rows; returns the new state |
| `set_suki_nickname(p_rider_id uuid, p_nickname text)` | sets or clears the private nickname | caller's own suki row; 1–30 chars after trim, or null |
| `my_sukis()` | `rider_id, short_name, nickname, vehicle_tier, errands_together, rating_avg, rating_count, availability` | only the caller's rows; rating via the same rules as `rider_rating_summaries` (lag + 5 minimum); availability from `rider_presence` + active errand, as a text state only |
| `suki_states(p_rider_ids uuid[])` | per rider: `errands_together`, `is_suki`, `can_add` | caller's own errands only, riders who delivered to the caller, at most 50 ids; feeds the button, the "2 more errands" line and picker hearts |
| `rider_errand_customer` (existing) | add `is_suki boolean` | unchanged access rules |

- **No change to `customer_select_rider`, and none to `match_riders_nearby` unless §8.2 changes the
  point riders are measured from.** The list stays nearest first; the app only adds hearts and short
  names from `my_sukis()`, as it already merges rating summaries (SCALABILITY.md hot path unchanged).
- Short name: `first_name || ' ' || left(last_name, 1) || '.'` from `rider_identities`, returned only
  inside these RPCs, only for riders on the caller's list or who delivered the caller's errand.

### 6.3 Direct booking: two calls, no new RPC

`create_errand_v2` (unchanged) → `customer_select_rider(errand, suki)` (unchanged). If the second
call fails, the errand is left in `awaiting_rider` and the app shows the picker. That **is** the
fallback, so a combined RPC adds nothing but a second copy of the checks. On rider-based fares the
app calls `quote_rider_fees` between the two (§5.3).

### 6.4 Tests

- **pgTAP `customer_sukis.test.sql`:** grants and RLS (no client writes, only own rows); can't add a
  rider never delivered by; refused at 1 and 2 delivered errands, allowed at 3; cancelled errands don't count;
  `suki_states` counts and hides strangers; cap of 10; remove; `my_sukis` hides other
  customers' lists; availability is one of the three words and leaks no position; short name only for
  allowed riders; rider sees `is_suki`.
- **`permission_matrix.test.sql`:** `set_suki`, `set_suki_nickname`, `suki_states`, `my_sukis` as client functions.
- **Shared Vitest `domain/suki.ts`:** `SUKI` constants, `sukiAvailabilityLabel`, ordering of the
  Home row (available → busy → offline); `sukiUnlockHint` ("2 more errands…"); parity test reading the migration for the cap and the 3 (as
  `ratings.test.ts` does).
- **Mobile:** friendly-error messages for "not your rider yet", "suki list is full"; prototype backend
  with two sample sukis.

## 7. Build order (each step runs on its own)

1. **Docs:** ADR-045, `PHASE1_LOCKED.md` (suki: unlocked at 3 delivered errands, then the customer's choice; max 10),
   ADR-039 / rewards spec / F9.2 row (drop "suki priority"), F9.5 row in
   `FEATURES.md` / `PHASE1_STATUS.md`, WORKBOARD claim, Rendyll's OK.
2. **Shared domain** `suki.ts` + tests.
3. **Migration + pgTAP**, rls-reviewer, then `test:db:hosted`, then push (each on the developer's yes).
4. **App lib** `lib/suki.ts` + prototype backend.
5. **UI:** Make suki button (delivered card, Activity) → Home row → pinned request form + "Send to
   Juan" → fallback messages → Manage screen → picker hearts and names → rider "Your suki customer" tag.
6. **Check in the browser prototype** at 320 and 375 px, then on a phone with the live app.

## 8. Decisions

**Decided by the developer (2026-12-14):**
- Suki is the customer's preference, **unlocked after 3 delivered errands** with that rider. Nothing
  makes, suggests or ranks a suki automatically.
- Riders are suggested by location: nearest first.

**Still open:**
1. **Nearest to what?** Today the list measures from the **store pin** when the customer pinned one,
   otherwise the drop-off. "Nearest to the customer" would always measure from the **drop-off**.
   For Pabili with a pinned store, the rider nearest the store usually arrives sooner; for "any nearby
   store" and Padeliver pickup it's the same question. Recommended: keep the store pin when there is one,
   drop-off otherwise (today's rule). Switching is a small app change, no migration.
2. **Names:** recommended the verified short name "Juan D." plus an optional private nickname only the
   customer sees (§4.2), rather than a nickname alone. Needs the rider notice update.
3. **Rider sees "Your suki customer"** on the job. Recommended: yes.
4. **Availability words** (Available / On a job / Offline) for the customer's sukis. Recommended: yes.
5. **Rendyll's claim** on F9.x. Take suki as F9.5 on `xyp-frontend`, or leave it to Dev A.
