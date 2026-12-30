# Launch requirements: design (short)

**Date:** 2026-12-30 · **Status:** waiting for approval · **Size:** small (docs only, no code)

## Why

Norte is going to open to the public, earning money from day one: Pabili and Padeliver across
the 4th District of Cebu, possibly with passenger rides (pasahero). The developers need one ordered
list of what to file and when, since some steps take weeks. They also need something they can hand to a
lawyer and an accountant. Today `docs/COMPLIANCE.md` covers data privacy only, and nothing covers
business permits, tax, consumer rules, contracts, the app store, or passenger transport.

## Goals

- One ordered checklist covering what has to be filed, written or set up before public launch.
  Each item is marked as blocking the launch or able to wait.
- A separate list of questions for a lawyer and an accountant, answerable one by one.
- Pasahero included as its own section, so the legal path for rides is known before anyone builds it.

## Non-goals and anti-goals

- **Not legal advice.** Both documents say so at the top. Anything not confirmed from an official
  source is marked unconfirmed.
- **No code.** Building pasahero needs both developers to agree (AGENTS.md rule 6; Phase 2 in
  `BLUEPRINT_ALIGNMENT.md`).
- **No personal details in the repo.** The repo is public (ADR-059). Owners' names, addresses,
  IDs, ownership shares and the owners' agreement never go into `docs/`.
- **No copying `COMPLIANCE.md`.** The checklist links to it.

## Approaches

| | What | Trade-off |
|---|---|---|
| A | One doc in the repo, with the lawyer questions at the end | Simple, but the ownership and liability questions would be public or left out |
| **B (chosen)** | Public checklist in the repo, plus a private memo for the lawyer and accountant outside the repo | The lawyer gets the whole picture and the repo stays clean; the memo isn't version-tracked |
| C | Everything private | Nothing sensitive in the repo, but progress can't be tracked with the other launch checklists |

The developer picked B on 2026-12-30.

## Output 1: `docs/LAUNCH_REQUIREMENTS.md` (public)

**Top of the doc:**
- "Not legal advice"
- the date the sources were checked
- the operator's registered business name, and that it's a DTI-registered sole proprietorship in Bogo City
- a legend for the columns

**Sections, in the order things get done:**
1. **Business set-up:**
   - DTI business name (done; city scope);
   - barangay clearance;
   - Bogo City Mayor's/business permit;
   - BIR registration, invoices and books;
   - what changes when operating in other 4th District towns.
2. **Data privacy:** a pointer to `COMPLIANCE.md`, plus naming a Data Protection Officer and whether NPC registration applies.
3. **Online business and consumer rules:** the Internet Transactions Act and what it asks of online platforms, and the rules for showing prices, refunds and complaints.
4. **Terms and policies to write:**
   - customer terms;
   - the rider agreement;
   - the refund and dispute policy;
   - the final privacy notice;
   - the operator's name shown in the app and on receipts.
5. **Payments:** PayMongo merchant checks, a business GCash or e-wallet account, and whether prepaid rider credit counts as e-money (flagged for the lawyer).
6. **Riders:** the clearances already collected, whether riders are contractors or employees (flagged for the lawyer), and riders' own tax registration (flagged for the accountant).
7. **Pasahero (passenger rides):** the regulators and permits by vehicle type: motorcycle taxi, tricycle (franchised by each town), and car (LTFRB). Also passenger insurance, and whether a ride-booking app needs its own accreditation. Marked "blocks rides only".
8. **Google Play:**
   - developer account type (individual or organisation);
   - the data safety form;
   - account deletion, which is already built;
   - background-location permission declaration;
   - a public privacy-policy link.

**Each row has:** Item · Issued by / where · Blocks (pilot · public launch · rides · later) · Rough lead time ·
Official source (link) · Confirm with (lawyer / accountant / office / none) · Status (done · to do · unconfirmed).

## Output 2: the private memo (outside the repo)

- **Format:** a Word document, saved outside the `norte` folder; the exact folder is the developer's choice.
- **Layout:** numbered questions, grouped:
  1. ownership and the owners' agreement;
  2. liability under a sole proprietorship;
  3. tax: when commission counts as income, and riders' own taxes;
  4. holding money: e-money status of rider credit, and a business account versus a personal one;
  5. riders: contractor or employee;
  6. operating outside Bogo: DTI scope and town permits;
  7. pasahero.
- **Each question has** a short "How Norte works today" note, so the lawyer doesn't need the code, plus a blank answer line.
- **What it may contain:** the business details the lawyer needs. No ID numbers.

## How the research is done

- Official sources first: DTI, BIR, the National Privacy Commission, the text of each law (Official
  Gazette or LawPhil), LTFRB and DOTr, Bogo City, Google Play help, PayMongo, and BSP.
- Every item links to its source and the date it was checked. A rule that can't be confirmed from an
  official page is marked unconfirmed, never guessed.
- Lead times are approximate and marked so.

## Left to the builder

- Exact wording, row order within a section, and table formatting.
- Which item each lawyer question is linked to.
- After the doc is written: a one-line link from `COMPLIANCE.md` and `PILOT_CHECKLIST.md`, and a line on the WORKBOARD (Dev A block).
