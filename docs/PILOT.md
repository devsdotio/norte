# Bogo pilot scope

**Goal:** Prove **pasabuy + Padeliver** with **customer-picked riders**, tiered vehicles, and **cash-on-hand limits**.

## In scope (Phase 1)

| Flow | Must work |
|------|-----------|
| **Norte Pabili** | Request → pick rider → rider confirm → buy → receipt → deliver → COD settlement |
| **Settlement** | Auto `rider_fronts_cod` under float; over the new-customer cap the customer pays the store themselves (`customer_paid_seller`); the server refuses `customer_prefund_rider` until F6.2 (ADR-033) |
| **Norte Padeliver** | Pickup/drop-off; `customer_paid_seller`; delivery fee only |
| **Rider** | KYC, tier, declare cash on hand, toggles online, accept/decline |
| **Trust** | Chat, ratings, basic admin KYC queue |
| **Geo** | Bogo `service_zone` only |

## Out of scope (defer)

- Full merchant menus / in-app store catalogs (later). The F2.7 store list for picking where to buy is Phase 1 (ADR-037).
- Sakay / Barkada (Phase 2).
- Multi-municipality 4th district (enable zones after Bogo stable).

## Success metrics (suggested)

- Median time from confirm → delivery for Pabili under 60 min in town proper.
- &lt;5% disputes on goods amount vs receipt.
- Riders not accepting jobs beyond float (zero manual ops overrides per 100 trips).

## Fare (starting point)

- Delivery fee: seeded default **₱55** flat (locked); hosted Bogo runs ₱5 + ₱2/km, set by ops 2026-12-09 — see `docs/PHASE1_LOCKED.md`.

Details: `docs/PAYMENTS.md`.