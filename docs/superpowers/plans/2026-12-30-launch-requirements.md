# Launch requirements implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a public, sourced launch checklist (`docs/LAUNCH_REQUIREMENTS.md`) and a private Word memo of questions for a lawyer and an accountant, covering Pabili, Padeliver and pasahero.

**Architecture:** Research comes first and goes into git-ignored notes, one file per section, each claim with its official source and the date it was checked. The public checklist and the private memo are both written from those notes. The memo is saved outside the repo. Checks are scripted greps (privacy, row shape, sources), not unit tests, because there's no code.

**Tech Stack:** Markdown; Word document via the `anthropic-skills:docx` skill; web research through the `web-fetch` agent and WebSearch.

**Spec:** `docs/superpowers/specs/2026-12-30-launch-requirements-design.md`

## Global Constraints

- **Not legal advice.** Both documents open with that statement and the date the sources were checked.
- **Nothing personal in the repo.** The repo is public (ADR-059), so no owner names, home addresses, ID or TIN numbers, ownership shares or agreement terms go into any committed file, this plan included.
- **Unconfirmed means unconfirmed.** A rule not confirmed from an official page is marked `unconfirmed`, never guessed. Lead times are marked approximate (`~`).
- **Official sources first:** DTI, BIR, the National Privacy Commission (privacy.gov.ph), law texts from the Official Gazette or LawPhil, LTFRB, DOTr, Bogo City, Google Play Help, PayMongo, BSP. Use a secondary source only when no official one exists, and label it.
- **Checklist columns, in this order:** Item · Issued by / where · Blocks · Lead time · Source · Confirm with · Status.
- **Blocks values:** `pilot` · `public launch` · `rides` · `later`. **Confirm with values:** `lawyer` · `accountant` · `office` · `none`. **Status values:** `done` · `to do` · `unconfirmed`.
- **Checklist sections, in this order:** 1 Business set-up · 2 Data privacy · 3 Online business and consumer rules · 4 Terms and policies · 5 Payments · 6 Riders · 7 Pasahero · 8 Google Play.
- **Don't repeat `COMPLIANCE.md`:** section 2 links to it and lists only what it lacks.
- **No code,** and no pasahero build (AGENTS.md rule 6).
- **WORKBOARD:** edit only the Dev A block.

## Review Focus

1. **A personal detail reaches a committed file.** Expected: none does. Task 2's privacy check runs on every changed file, the patterns come from a git-ignored file, and the check runs once more before the final commit.
2. **A row says "done" or states a rule with no source link.** Expected: every row has a URL or `unconfirmed`. Task 2 checks the row shape.
3. **A pasahero rule is presented as settled when the programme is a pilot or keeps changing,** as motorcycle taxis are. Expected: the row says what the source shows and when it was checked, and points to the lawyer. Task 1 asks for the programme's current legal status.
4. **The memo ends up inside the repo, or in a folder synced to a public place.** Expected: the path is outside `C:\Users\admin\Desktop\norte` and `git status` doesn't show it. Task 3 checks this.
5. **A source link is dead or blocked when a lawyer clicks it.** Expected: every link is fetched once. One that fails is marked `(link not reachable 2026-12-30)` and kept, not removed. Task 2 checks this.

---

### Task 1: Research notes

**Files:**
- Create (git-ignored): `.superpowers/sdd/2026-12-30-launch-requirements/research/<n>-<section>.md`, one per checklist section 1–8
- Create (git-ignored): `.superpowers/sdd/2026-12-30-launch-requirements/private-patterns.txt`. One pattern per line: the owners' surnames, the home-address prefix used in the agreement, and the TIN/ID regex `[0-9]{3}-[0-9]{3}-[0-9]{3}`. Taken from the owners' agreement shared in the conversation; never committed.

**Interfaces:**
- Produces: for each section, a notes file of claims written as `- <claim> — <URL> (checked 2026-12-30) — <confirmed|unconfirmed> — <blocks> — <confirm with> — <lead time or "unknown">`. Tasks 2 and 3 read only these files.

**What each section must answer:**
1. **Business set-up:**
   - what a city-scope DTI name covers;
   - barangay clearance;
   - the Bogo City business permit (requirements, renewal month);
   - BIR registration for a sole proprietor: the registration form, the Certificate of Registration, invoices under the Ease of Paying Taxes Act, books, and the "Ask for receipt" notice;
   - what operating in other 4th District towns requires: a permit per town? a wider DTI scope?
2. **Data privacy:** DPO designation, and the NPC registration thresholds (headcount or record count, sensitive personal information). Anything already in `COMPLIANCE.md` is noted as "covered" and not repeated.
3. **Online business and consumer rules:**
   - RA 11967, the Internet Transactions Act: who counts as a platform or e-marketplace, and the duties and registration it sets;
   - its implementing rules;
   - the Consumer Act and DTI rules on price display, refunds and complaints.
4. **Terms and policies:** what Philippine law requires the terms, refund policy and privacy notice to contain, and that the operator's registered business name must appear.
5. **Payments:**
   - PayMongo's business verification for a sole proprietor;
   - GCash or Maya business accounts;
   - BSP Circular 649 and its successors on e-money: does prepaid, non-withdrawable rider credit fall under them? Marked `lawyer`.
6. **Riders:** police and NBI clearance practice, the DOLE guidance on contractors versus employees (Department Order 174 or the current one), riders' own BIR registration, and any withholding duty. Marked `lawyer` or `accountant`.
7. **Pasahero:**
   - **Motorcycle taxi:** the current legal status, whether a pilot programme or a law, who regulates it (LTFRB, DOTr), and whether new operators are accepted.
   - **Tricycle:** franchised by each town under the Local Government Code. What a booking app must do.
   - **Car rides:** LTFRB TNC/TNVS accreditation.
   - **Passenger insurance:** for example a PAMI requirement.
   - Each item is marked `rides`.
8. **Google Play:**
   - personal versus organisation developer account, and the verification each needs (D-U-N-S for an organisation);
   - the data safety form;
   - account deletion and its web link;
   - the background-location permission declaration;
   - a public privacy-policy URL;
   - the testing requirement for new personal accounts.

- [ ] **Step 1: Create the workspace, the notes folder and `private-patterns.txt`**

Run: `git check-ignore -q .superpowers/sdd/2026-12-30-launch-requirements/private-patterns.txt && echo ignored`
Expected: `ignored`

- [ ] **Step 2: Research sections 1–8**

Search the web (WebSearch, standard mode first) and read each page with the `web-fetch` agent. A section's agent gets only that section's questions above and the claim format. It doesn't get the private patterns or any personal details.

- [ ] **Step 3: Check the notes**

Run: `for f in .superpowers/sdd/2026-12-30-launch-requirements/research/*.md; do echo "$f $(grep -c '^- ' "$f") claims, $(grep -c 'unconfirmed' "$f") unconfirmed, $(grep -Lc 'https://' "$f")"; done`
Expected: 8 files. Each has at least 3 claims, and every claim line contains `https://` or the word `unconfirmed`.

No commit; the notes are git-ignored.

### Task 2: `docs/LAUNCH_REQUIREMENTS.md`

**Files:**
- Create: `docs/LAUNCH_REQUIREMENTS.md`
- Modify: `docs/COMPLIANCE.md` (one line under the title: "Business, tax, consumer, Play Store and passenger requirements: `LAUNCH_REQUIREMENTS.md`")
- Modify: `docs/PILOT_CHECKLIST.md` (one line under "Before the phone run" pointing to `LAUNCH_REQUIREMENTS.md` for what must be filed before public launch)
- Modify: `docs/team/WORKBOARD.md` (Dev A block, one line)

**Interfaces:**
- Consumes: Task 1 notes, and `private-patterns.txt` for the privacy check.
- Produces: the section headings `## 1. Business set-up` through `## 8. Google Play`, and row IDs `L1.1`, `L1.2`, …, `L8.n`. Task 3's memo cites these IDs.

**Top of the doc:**
- the title;
- "Not legal advice: a working list for the owners and their lawyer and accountant. Sources checked 2026-12-30.";
- the operator: NORTEEXPRESS ERRAND SERVICES, a DTI-registered sole proprietorship, City of Bogo, Cebu (city scope; registered 2026-12-21, valid to 2031-12-21);
- the legend for Blocks, Confirm with and Status;
- "Questions for the lawyer and accountant are in a separate private memo, kept outside this public repo."

Then the 8 sections. Each has a table in the column order from Global Constraints, then a "Notes" line only when needed.

- [ ] **Step 1: Write the doc from the notes**

- [ ] **Step 2: Privacy check**

Run: `grep -n -i -E -f .superpowers/sdd/2026-12-30-launch-requirements/private-patterns.txt docs/LAUNCH_REQUIREMENTS.md docs/COMPLIANCE.md docs/PILOT_CHECKLIST.md docs/team/WORKBOARD.md docs/superpowers/plans/2026-12-30-launch-requirements.md docs/superpowers/specs/2026-12-30-launch-requirements-design.md; echo "exit $?"`
Expected: no lines, and `exit 1` (no match).

- [ ] **Step 3: Row shape and sources check**

Run: `awk -F'|' '/^\| L[0-9]/{n++; if (NF!=9) print "bad cols: "$0; if ($6 !~ /https:\/\// && $0 !~ /unconfirmed/) print "no source: "$2} END{print n" rows"}' docs/LAUNCH_REQUIREMENTS.md`
Expected: no "bad cols" or "no source" lines, and at least 30 rows.

- [ ] **Step 4: Link check**

Fetch every distinct URL once, with the `web-fetch` agent or `curl -sIL -o /dev/null -w '%{http_code} %{url_effective}\n'`. Mark each link that fails `(link not reachable 2026-12-30)` beside it.
Expected: every URL either answers 2xx/3xx or carries the mark.

- [ ] **Step 5: Commit by path**

```bash
git add -- docs/LAUNCH_REQUIREMENTS.md docs/COMPLIANCE.md docs/PILOT_CHECKLIST.md docs/team/WORKBOARD.md
git commit -m "docs: launch requirements checklist (business, tax, consumer, payments, riders, pasahero, Play)" -- docs/LAUNCH_REQUIREMENTS.md docs/COMPLIANCE.md docs/PILOT_CHECKLIST.md docs/team/WORKBOARD.md
```

### Task 3: The private memo (Word, outside the repo)

**Files:**
- Create: `C:\Users\admin\Documents\NorteExpress legal\Norte - questions for lawyer and accountant - 2026-12-30.docx`. This is a default; the developer may name another folder outside the repo.

**Interfaces:**
- Consumes: the Task 1 notes, Task 2's row IDs, and the business facts from the conversation (registered name, DTI scope and dates, the owners' agreement and the gaps found in it).

**Content:**
- **Title page:** "Not legal advice", the date, the business name, and the purpose.
- **Then numbered questions, Q1 onwards, in seven groups:**
  1. Ownership and the owners' agreement: signing and notarising, losses and liability, decisions and deadlock, leaving (death, incapacity, removal, valuing the software), the tax-reserve percentage, the arbitration-versus-courts clause, confidentiality, and the trigger for moving to an SEC corporation.
  2. Liability under a sole proprietorship, and insurance.
  3. Tax: when top-ups and commission count as income, invoices, and riders' own taxes and any withholding.
  4. Holding money: the e-money status of rider credit, and a business account versus a personal e-wallet.
  5. Riders: contractor or employee, and the rider agreement.
  6. Operating outside Bogo: DTI scope and the permit for each town.
  7. Pasahero: each vehicle type.
- **Each question has:**
  - **How Norte works today:** 1–3 sentences in plain words. For the money questions this includes the worked example: ₱300 goods + ₱45 delivery fee + ₱0 service fee, with Norte's 12% of the delivery fee (₱5.40) taken from the rider's prepaid credit.
  - **Related checklist item:** the `L` ID.
  - **Answer:** a blank space.
- **No ID numbers, TINs or signatures.** Names only where a question needs them.

- [ ] **Step 1: Build the docx with the `anthropic-skills:docx` skill**

- [ ] **Step 2: Check where it is**

Run: `ls -la "/c/Users/admin/Documents/NorteExpress legal/"; cd /c/Users/admin/Desktop/norte && git status --short`
Expected: the `.docx` is listed. `git status` shows nothing new from this task.

- [ ] **Step 3: Check the content**

Extract the text (as the docx skill describes) and count the question headings and the "How Norte works today" lines.
Expected: the two counts are equal and both at least 25. No line matches the TIN/ID regex.

No commit; the memo is outside the repo.

### Finish

- Run the Task 2 privacy check once more on `git diff --name-only origin/staging...HEAD`.
  Expected: no match.
- Hand over the memo path and the checklist. Don't push or open a PR unless the developer asks.
