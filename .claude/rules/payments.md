---
paths:
  - "packages/shared/src/domain/{payments,money,fares,service-fee,credit,earnings,goods-budget,cancel-cases,customer-trust}*.ts"
  - "packages/shared/src/config/**/*.ts"
  - "apps/mobile/src/lib/{rider-credit,rider-earnings,errand-receipts,budget-requests,delivery-quote,customer-hold}*.ts"
  - "apps/web-admin/src/lib/admin/credit*.ts"
  - "apps/web-admin/src/app/(admin)/topups/**/*"
---

# Money: fares, float, commission, settlement

Canonical: `docs/PAYMENTS.md`, numbers in `docs/PHASE1_LOCKED.md` and `config/pilot-bogo.ts`.

- Integer centavos everywhere; pesos only when displayed.
- The server owns every balance (sum of ledger rows). Apps read and send requests, never compute a balance.
- Fare math changed → update `fares.ts` + tests, run `node scripts/gen-fare-cases.mjs`, and change the
  SQL fare function to match (the `fares_generated` SQL test compares them).
