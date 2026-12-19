## Feature

- Feature ID(s): F_
- Phase: 1 | 2

## Summary


## Test plan

- [ ] `pnpm verify` (CI no longer runs on PRs, ADR-047)
- [ ] New behaviour has new tests; existing tests untouched, or logged in `docs/team/TEST_CHANGES.md`
- [ ] `pnpm test:db:hosted` or `npx supabase test db` (if SQL or RPCs changed)
- [ ] Manual steps:

## Docs

- [ ] Updated `docs/FEATURES.md` status if shipping a feature
- [ ] Updated `docs/PHASE1_STATUS.md` alongside `FEATURES.md`
- [ ] Updated `docs/DECISIONS.md` if architecture changed
- [ ] Session log in `docs/team/sessions/` + WORKBOARD block updated (`/handoff`)