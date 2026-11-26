# @sugo/mobile

Expo (React Native) app with **customer** and **driver** build flavors (ADR-002).

## Next steps

1. Initialize Expo with dev builds (not Expo Go for production GPS/maps).
2. Wire `@sugo/shared` for types and brand tokens.
3. Configure EAS profiles: `customer`, `driver`.
4. Expo Router route groups: `(customer)`, `(driver)`.

See `docs/ARCHITECTURE.md` and `AGENTS.md`.