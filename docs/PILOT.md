# Bogo pilot scope

**Goal:** Prove **pasabuy + Padeliver** with **customer-picked riders**, tiered vehicles, and **cash-on-hand limits**.

## In scope (Phase 1)

| Flow | Must work |
|------|-----------|
| **Sugo Pabili** | Request → pick rider → rider confirm → buy → receipt → deliver → COD settlement |
| **Settlement** | Auto `rider_fronts_cod` under float; UI path to `customer_prefund_rider` when over cap |
| **Sugo Padeliver** | Pickup/drop-off; `customer_paid_seller`; delivery fee only |
| **Rider** | KYC, tier, declare cash on hand, toggles online, accept/decline |
| **Trust** | Chat, ratings, basic admin KYC queue |
| **Geo** | Bogo `service_zone` only |

## Out of scope (defer)

- Full merchant menus / in-app store catalogs (F2.7 optional directory only later).
- Sakay / Barkada (Phase 2).
- Multi-municipality 4th district (enable zones after Bogo stable).

## Success metrics (suggested)

- Median time from confirm → delivery for Pabili under 60 min in town proper.
- &lt;5% disputes on goods amount vs receipt.
- Riders not accepting jobs beyond float (zero manual ops overrides per 100 trips).

## Fare (starting point)

- Delivery fee **₱50–₱60** base in Bogo config + per-km if needed (F3.3 / zone table).

Details: `docs/PAYMENTS.md`.