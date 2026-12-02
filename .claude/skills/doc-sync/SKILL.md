---
name: doc-sync
description: Check Norte status docs against the actual code and fix drift — feature statuses in PHASE1_STATUS.md/FEATURES.md, migration counts, stack claims in ARCHITECTURE.md, brand tokens vs PRODUCT.md. Use after merging a feature, weekly, or when the developer asks "are the docs up to date?".
---

# Doc sync

Delegate the scan to the `doc-drift-auditor` subagent so file contents stay out of this context.
Ask it for a findings table: `doc · claim · what the code shows · suggested fix`.

Then:

1. Apply fixes that are pure facts (counts, file names, a status that code clearly proves) directly.
2. For anything that implies a product or architecture choice (e.g. a doc names a library that
   isn't installed — install it or change the doc?), list it for the developer instead of picking.
3. Never mark a feature `[x]` / ✅ from code alone unless the UI path exists end-to-end; if unsure use 🔧 / `[~]`.
4. Show the developer the resulting doc diff.
