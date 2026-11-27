# Sugo

**Pasabuy and delivery** for Bogo City (pilot) → **4th District, North Cebu**.

Customers pick a rider → rider confirms → buys and/or picks up → pays per [docs/PAYMENTS.md](./docs/PAYMENTS.md) (COD float, prefund, or delivery-only).

## Docs

| Document | Description |
|----------|-------------|
| [AGENTS.md](./AGENTS.md) | AI + dev instructions |
| [docs/PRODUCT.md](./docs/PRODUCT.md) | Product & tiers |
| [docs/PAYMENTS.md](./docs/PAYMENTS.md) | **Cash on hand, settlement modes** |
| [docs/PILOT.md](./docs/PILOT.md) | Bogo MVP scope |
| [docs/FEATURES.md](./docs/FEATURES.md) | Feature tracker |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Stack |
| [docs/DECISIONS.md](./docs/DECISIONS.md) | ADRs |

## Monorepo

```bash
pnpm install
pnpm --filter @sugo/shared typecheck
```

## Contributing

[CONTRIBUTING.md](./CONTRIBUTING.md)