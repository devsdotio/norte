# Sugo

Capability-based mobility and logistics for provincial markets — **Bogo City** pilot, expanding across **4th District, North Cebu**.

## Docs

| Document | Description |
|----------|-------------|
| [AGENTS.md](./AGENTS.md) | Instructions for humans and AI assistants |
| [docs/PRODUCT.md](./docs/PRODUCT.md) | Product, tiers, brand |
| [docs/FEATURES.md](./docs/FEATURES.md) | Feature tracker (F1.1, …) |
| [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md) | Stack and monorepo |
| [docs/DECISIONS.md](./docs/DECISIONS.md) | ADRs |
| [docs/GAP_ANALYSIS.md](./docs/GAP_ANALYSIS.md) | Initial gaps addressed and remaining |
| [docs/OPEN_QUESTIONS.md](./docs/OPEN_QUESTIONS.md) | Team discussion backlog |

## Monorepo

```bash
corepack enable
pnpm install
pnpm typecheck
```

```
apps/mobile      Expo — customer + driver flavors (scaffold pending)
apps/web-admin   Next.js admin (scaffold pending)
packages/shared  Shared types, Zod, brand tokens, maps interface
```

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md).

## License

See [LICENSE](./LICENSE).