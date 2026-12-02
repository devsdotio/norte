# Test changes

Existing tests protect features that already work. Add new ones freely; change an existing one
only when the **behaviour it checks was deliberately changed**, never to make a failing build pass.

`scripts/check-tests.mjs` (CI) fails when a test is removed, renamed or skipped without a line here:

    - YYYY-MM-DD · `path/to/file.test.ts` · "exact test title" · why the old behaviour no longer applies

## Log

_(nothing removed yet)_
