# Launch requirements (Philippines)

> **Not legal advice.** This is a working list for the owners and their lawyer and accountant. Sources were
> checked on **2026-12-30**. Rules change, so confirm each item before relying on it.

**Operator:** NORTEEXPRESS ERRAND SERVICES, a DTI-registered sole proprietorship in the City of Bogo, Cebu.
It has City/Municipality scope, was registered 2026-12-21 and is valid until 2031-12-21.
**Scope:** Pabili and Padeliver in Bogo first, then the 4th District. Section 7 covers pasahero (passenger rides),
which is not built and not decided (AGENTS.md rule 6).

Questions for the lawyer and accountant are in a separate private memo, kept outside this public repo. Data
privacy work already tracked lives in [`COMPLIANCE.md`](COMPLIANCE.md) and isn't repeated here.

**How to read the tables**

- **Blocks:**
  - `pilot`: needed before the first paid order.
  - `public launch`: needed before the app is open to everyone, on Google Play.
  - `rides`: needed only for pasahero.
  - `later`: needed when expanding or growing.
- **Lead time:** approximate (`~`). `unknown` means no source gave one.
- **Confirm with:** `lawyer`, `accountant`, `office` (the issuing office) or `none`.
- **Status:**
  - `done`: already in place.
  - `to do`: the rule is confirmed and still needs doing.
  - `unconfirmed`: the rule itself couldn't be confirmed from an official page.
- **Unreachable official sites:** several returned errors to our research tools on 2026-12-30: privacy.gov.ph (403), ltfrb.gov.ph (403), the DOLE advisory pages (403), and bogocity.gov.ph (no such site). Items that depend on them are marked `unconfirmed` and point to a secondary source.

**Deadline to watch:** BIR registration is due by **2027-01-20**: 30 days after the DTI certificate, or the
first paid order if that comes sooner (L1.6).

## 1. Business set-up

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L1.1 | DTI business name registered. The scope is where offices or branches may use the name, not where customers may order from. | DTI (BNRS) | pilot | done | [DTI BNRS FAQ](https://bnrs.dti.gov.ph/index.php/faq) | none | done |
| L1.2 | An office, hub or branch in another town falls outside City scope. Changing scope is a new application: Regional ₱1,000 / National ₱2,000, plus ₱30 stamp tax. It's unclear whether a rider meeting point counts as an office. | DTI Cebu Provincial Office | later | unknown | [DTI BNRS FAQ](https://bnrs.dti.gov.ph/index.php/faq) | office | unconfirmed |
| L1.3 | Barangay business clearance from the barangay where the business is located, before the Mayor's permit. The barangay must act within 7 working days. | Barangay hall | pilot | ~1 week | [RA 7160 Sec. 152(c)](https://lawphil.net/statutes/repacts/ra1991/ra_7160_1991.html) | office | to do |
| L1.4 | Bogo City Mayor's (business) permit. A 2019 local list mentions the DTI certificate, barangay clearance, community tax certificate, lease (if renting), zoning, real property tax and occupancy clearances. Get the current checklist at City Hall. | Bogo City Hall, business permits office | pilot | unknown | [The Bogo Times (secondary, 2019)](https://blog.thebogotimes.com/search/label/business) | office | unconfirmed |
| L1.5 | Local business tax and permit renewal are paid within the first 20 days of January each year. Ask whether a business starting in late December or January files for 2027 by 2027-01-20. | Bogo City Treasurer | pilot | deadline 20 Jan yearly | [RA 7160 Secs. 165, 167](https://lawphil.net/statutes/repacts/ra1991/ra_7160_1991.html) | office | to do |
| L1.6 | BIR registration (Form 1901, ₱30 stamp tax) on or before the business starts: the first sale, or 30 days after the DTI certificate or Mayor's permit, whichever is first. That makes it **2027-01-20 at the latest**. | BIR Revenue District Office, or ORUS online | pilot | ~1–2 weeks | [BIR RMC 91-2024 digest](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2091-2024%20Digest.pdf) | accountant | to do |
| L1.7 | Choose the income tax option at registration, e.g. the 8% option on Form 1901. | BIR | pilot | at registration | [BIR tax guide for sole proprietors](https://bir-cdn.bir.gov.ph/BIR/pdf/TAX%20GUIDE%20FOR%20SOLE%20PROPRIETORS%20AND%20PROFESSIONALS%20AS%20OF%201120.pdf) | accountant | to do |
| L1.8 | Certificate of Registration (Form 2303) and Notice to Issue Invoice. Display them; online sellers post the electronic COR or its QR code on their platform. All business names must be on the COR. | BIR | public launch | with L1.6 | [BIR RMC 91-2024 digest](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2091-2024%20Digest.pdf) | accountant | to do |
| L1.9 | Invoices, not official receipts, for services (EOPT). An invoice for each sale of ₱500 or more, on request, and one end-of-day invoice when small sales total ₱500. Invoices need an Authority to Print. | BIR | pilot | with L1.6 | [BIR RMC 77-2024 digest](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2077-2024%20Digest.pdf) | accountant | to do |
| L1.10 | Register the books of accounts before the first quarterly return is due, and keep them 5 years. | BIR | pilot | before first quarterly return | [BIR tax guide for sole proprietors](https://bir-cdn.bir.gov.ph/BIR/pdf/TAX%20GUIDE%20FOR%20SOLE%20PROPRIETORS%20AND%20PROFESSIONALS%20AS%20OF%201120.pdf) | accountant | to do |
| L1.11 | Check whether e-invoicing (RMC 98-2026, by 2026-12-31 for Small, Medium and Large e-commerce taxpayers) applies. Micro taxpayers are exempt. | BIR | later | ~20 working days for a permit | [BIR RMC 98-2026 digest](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2098-2026%20Digest.pdf) | accountant | unconfirmed |
| L1.12 | Other 4th District towns: sales by a branch or sales outlet are taxed where it is. It's unclear whether riders based in a town with no office make a "branch" that needs that town's permit and a BIR branch registration. | Each town hall; BIR | later | unknown | [RA 7160 Sec. 150](https://lawphil.net/statutes/repacts/ra1991/ra_7160_1991.html) | lawyer | unconfirmed |

## 2. Data privacy

The privacy notice, consent, KYC retention, breach contact and Sentry are already tracked in [`COMPLIANCE.md`](COMPLIANCE.md). This table lists only what that file doesn't cover.

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L2.1 | Name a Data Protection Officer: one of the owners can be named, by appointment letter. Give their identity to any user who asks. | Norte (internal) | pilot | ~1 day | [RA 10173 Sec. 21(b)](https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html) | lawyer | to do |
| L2.2 | Riders' government ID photos are **sensitive personal information**. | — | pilot | none | [RA 10173 Sec. 3(l)](https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html) | none | done (KYC handled as sensitive, ADR-017/018) |
| L2.3 | NPC registration is needed at 250 or more employees, at 1,000 or more people's sensitive data, or for high-risk processing; otherwise a sworn exemption declaration. Count the riders whose ID photos are held. | National Privacy Commission | pilot | within 20 days of go-live | [Legal500 summary of NPC Circular 2022-04 (secondary)](https://www.legal500.com/intelligence/philippines/privacy/all-things-registration-national-privacy-commission-issues-new-rules-on-registration-of-data-processing-systems) | lawyer | unconfirmed |
| L2.4 | Register the DPO's appointment with NPC within 20 days. | National Privacy Commission | pilot | within 20 days | [Legal500 (secondary)](https://www.legal500.com/intelligence/philippines/privacy/all-things-registration-national-privacy-commission-issues-new-rules-on-registration-of-data-processing-systems) | lawyer | unconfirmed |
| L2.5 | Written breach procedure: tell NPC and affected users within 72 hours of a notifiable breach. | Norte (internal) | public launch | none | [RA 10173 Sec. 20(f)](https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html); [72-hour rule, PNL Law (secondary)](https://pnl-law.com/blog/?p=6134) | lawyer | unconfirmed |

## 3. Online business and consumer rules

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L3.1 | The Internet Transactions Act (RA 11967) covers business-to-consumer online transactions, and lists "online delivery platforms" as digital platforms. | — | public launch | none | [RA 11967 Secs. 3, 4(d)](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html) | lawyer | to do |
| L3.2 | Decide which ITA role Norte has: e-retailer of its own delivery service, a digital platform connecting customers and riders, or an e-marketplace. Each comes with different duties. | — | public launch | unknown | [RA 11967 Secs. 4(e), 4(f), 4(j)](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html) | lawyer | unconfirmed |
| L3.3 | Register with DTI's E-Commerce Bureau: the Online Business Database and the Trustmark. DTI's Trustmark FAQ calls it both voluntary and mandatory. Filing needs the DTI certificate, BIR 2303, an ID and a written guide to your complaint process. Fees run ₱130–₱1,130; the initial fee is waived for micro businesses until 2026-12-31. | DTI E-Commerce Bureau | public launch | ~7 working days | [DTI Trustmark FAQ](https://trustmark.dti.gov.ph/faqs); [Trustmark guidelines](https://trustmark.dti.gov.ph/guideline) | office | unconfirmed |
| L3.4 | Show in the app the place of business address, a mobile or landline number and a valid email address. | — | public launch | none | [RA 11967 Sec. 23(f)(1)](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html) | none | to do |
| L3.5 | Show prices clearly. The ITA points to Consumer Act Art. 81. It's unclear whether an all-in total (goods estimate, delivery fee and service fee) must be shown before booking. | — | public launch | none | [RA 11967 Sec. 23(a)](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html); [RA 7394 Arts. 81–82](https://lawphil.net/statutes/repacts/ra1992/ra_7394_1992.html) | lawyer | unconfirmed |
| L3.6 | A complaint process inside the app that is easy to reach and works. A complaint counts as exhausted after 7 calendar days unresolved; after that it can go to DTI or the courts within 2 years. | Norte (internal) | public launch | none | [RA 11967 Secs. 23(i), 24, 28](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html) | none | to do (F7.4 problem reports exist; needs a written policy) |
| L3.7 | Invoices or receipts for all sales, paper or electronic (see L1.9). | BIR | public launch | with L1.6 | [RA 11967 Sec. 23(h)](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html) | accountant | to do |
| L3.8 | Liability: the seller is primarily liable to the consumer; a platform is liable only in listed cases. Which one Norte is depends on L3.2. | — | public launch | none | [RA 11967 Secs. 25–27](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html) | lawyer | to do |
| L3.9 | Implementing rules (JAO 24-03, May 2024) weren't read: DTI's download link serves a different document. | DTI | public launch | unknown | [Baker McKenzie summary (secondary)](https://insightplus.bakermckenzie.com/bm/consumer-goods-retail_1/philippines-implementing-rules-of-the-internet-transactions-act-issued) (link not reachable 2026-12-30) | lawyer | unconfirmed |

## 4. Terms and policies to write

None of these exist yet.

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L4.1 | Use the registered business name (NORTEEXPRESS ERRAND SERVICES) on receipts, invoices, terms and contracts. Using an unregistered name is a misdemeanor under Act No. 3883. | — | pilot | none | [Act No. 3883 Secs. 1, 4](https://lawphil.net/statutes/acts/act1931/act_3883_1931.html) | none | to do |
| L4.2 | Final privacy notice. Content required by Sec. 16(b): the data, purposes, recipients, storage period, the controller's contact details and the user's rights, including complaining to NPC. Show it before collecting data. | Norte (internal) | pilot | unknown | [RA 10173 Secs. 11, 16(b)](https://lawphil.net/statutes/repacts/ra2012/ra_10173_2012.html) | lawyer | to do (draft in app; `COMPLIANCE.md`) |
| L4.3 | Customer terms of service: the operator, prices, cancellation, refunds, the complaint path (L3.6) and liability (L3.8). The ITA's full list of required disclosures wasn't read (L3.9). | Norte (internal) | pilot | unknown | [RA 11967 Secs. 19, 20, 24](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html) | lawyer | to do |
| L4.4 | Rider agreement: independent contractor terms, the commission, credit rules, KYC and deactivation. It has to fit the answer to L6.1. | Norte (internal) | pilot | unknown | [DOLE LA 14-21 (page 403; see L6.2)](https://dole.gov.ph/news/labor-advisory-no-14-21-working-conditions-of-delivery-riders-in-food-delivery-and-courier-activities/) (link not reachable 2026-12-30) | lawyer | to do |
| L4.5 | Refund and dispute policy: who pays when goods are wrong, damaged or missing, and how long a refund takes. Refunds and replacements follow the Consumer Act. | Norte (internal) | public launch | unknown | [RA 11967 Secs. 20, 24](https://lawphil.net/statutes/repacts/ra2023/ra_11967_2023.html); [RA 7394 Art. 11](https://lawphil.net/statutes/repacts/ra1992/ra_7394_1992.html) | lawyer | to do |
| L4.6 | Rider credit terms. If the credit is e-money (L5.5), BSP requires terms naming the issuer, fees, refunds, complaints and 30 days' notice of changes. | — | public launch | unknown | [BSP Circular 1166](https://www.bsp.gov.ph/Regulations/Issuances/2023/1166.pdf) (link not reachable 2026-12-30) | lawyer | unconfirmed |

## 5. Payments

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L5.1 | Receive rider top-ups into an account in the business's name, not a personal one. No source addresses whether a personal e-wallet is a legal, tax or BSP problem. | GCash / bank | pilot | unknown | [PayMongo PH entity requirements](https://docs.paymongo.com/docs/account-settings-philippine-entities) | lawyer | unconfirmed |
| L5.2 | GCash for Business. The Premium wallet for sole proprietors reportedly needs the DTI certificate, BIR 2303 and TIN (GCash's help page returned 403). | GCash | pilot | unknown | [GCash help (secondary, page 403)](https://help.gcash.com/hc/en-us/articles/48456974006041) (link not reachable 2026-12-30) | office | unconfirmed |
| L5.3 | PayMongo verification for a sole proprietor: DTI certificate, the owner's ID, BIR 2303, and a notarised SPA if someone else signs up. Since 2026-11-27, basic business verification can't be skipped. Needed only when online top-ups are switched on. | PayMongo | later | unknown | [PayMongo PH entities](https://docs.paymongo.com/docs/account-settings-philippine-entities); [account setup](https://docs.paymongo.com/docs/account-settings-account-setup) | office | to do |
| L5.4 | Maya Business: sworn declaration filed by 10 January each year, or Maya withholds 1% on half of gross remittances (RR 16-2023). Applies only if Maya is used. | Maya / BIR | later | before 10 Jan yearly | [Maya withholding tax update](https://www.maya.ph/business/withholdingtaxupdates) | accountant | to do |
| L5.5 | **Is rider credit e-money?** BSP's definition needs the value to be accepted by others and withdrawable in cash. Rider credit is neither, and closed-loop wallets are excluded. A legal opinion is needed. | BSP | pilot | unknown | [BSP Circular 1166](https://www.bsp.gov.ph/Regulations/Issuances/2023/1166.pdf) (link not reachable 2026-12-30) | lawyer | unconfirmed |
| L5.6 | Is Norte an operator of a payment system that must register with BSP? The Act has no express exemption. | BSP | public launch | unknown | [RA 11127 Secs. 4(l), 10](https://lawphil.net/statutes/repacts/ra2018/ra_11127_2018.html) | lawyer | unconfirmed |
| L5.7 | When to invoice: at top-up (₱100–₱5,000) or as the 12% commission is used. | BIR | pilot | unknown | [BIR RMC 77-2024 digest](https://bir-cdn.bir.gov.ph/BIR/pdf/RMC%20No.%2077-2024%20Digest.pdf) | accountant | unconfirmed |

## 6. Riders

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L6.1 | Employee or independent contractor. Decided by the four-fold test, with control weighing most; how much the platform controls riders (rules, penalties) is the risk. | DOLE / courts | public launch | unknown | [Chambers article (secondary)](https://chambers.com/articles/engaging-individual-independent-contractors-in-the-philippines) | lawyer | unconfirmed |
| L6.2 | DOLE Labor Advisory 14-21 (2021) on delivery riders: employees get Labor Code benefits, contractors follow their contract, decided case by case; asks for safety gear and road-safety training. | DOLE | public launch | unknown | [DOLE LA 14-21 (page 403)](https://dole.gov.ph/news/labor-advisory-no-14-21-working-conditions-of-delivery-riders-in-food-delivery-and-courier-activities/) (link not reachable 2026-12-30) | lawyer | unconfirmed |
| L6.3 | DOLE Labor Advisory 22-26 (Nov 2026) on heat stress: route risk assessment, and no penalty for heat-safety breaks or cancellations. | DOLE | public launch | unknown | [Daily Tribune, 2026-11-12 (secondary)](https://tribune.net.ph/2026/11/12/dole-orders-heat-protection-for-delivery-riders) | lawyer | unconfirmed |
| L6.4 | Riders register with BIR as self-employed (Form 1901). Does Norte have any duty to withhold or report? RR 16-2023 targets e-marketplaces that pay merchants, and Norte pays riders nothing. | BIR | public launch | unknown | [KPMG on RR 16-2023 (secondary)](https://kpmg.com/ph/en/insights/2024/01/special-intax-january-2024-issue-1-volume-1.html) | accountant | unconfirmed |
| L6.5 | Riders hold an LTO licence and the motorcycle is LTO-registered. | LTO | pilot | none | [LTO v. City of Butuan, G.R. 131512](https://lawphil.net/judjuris/juri2000/jan2000/gr_131512_2000.html) | none | done (KYC collects licence and OR/CR for motor tiers, `kyc.ts`) |
| L6.6 | NBI or police clearance is industry practice, not found in law. | NBI / PNP | pilot | none | [Lalamove driver page](https://www.lalamove.com/en-ph/driver) | none | to do (F1.7 clearance upload not built, ADR-021) |
| L6.7 | **Goods delivery by motorcycle and LTFRB.** LTFRB-7 said in 2017 that no franchise is needed. In October 2026 LTFRB warned private vehicles doing paid logistics to get permits (₱200,000 per unit, RA 11659). Other sources say a franchise is needed. | LTFRB | pilot | unknown | [The Freeman, 2017 (secondary)](https://www.philstar.com/the-freeman/cebu-news/2017/12/20/1770504/ltfrb-clarifies-angkas-can-only-transport-goods-not-passengers); [ZigWheels, 2026-10-19 (secondary)](https://www.zigwheels.ph/car-news/ltfrb-cracks-down-on-use-of-private-vehicles-for-logistics-services-for-online-marketplaces) | lawyer | unconfirmed |

## 7. Pasahero (passenger rides)

Not built and not decided. Every row blocks only rides.

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L7.1 | There is no motorcycle-taxi law yet; a House bill is being consolidated. Rides run under LTFRB and DOTr rules (DOTr DO 2026-006, LTFRB MC 2026-048). | LTFRB / DOTr | rides | unknown | [Manila Bulletin, 2026-11-07 (secondary)](https://mb.com.ph/2026/11/07/yamsuan-has-message-for-dizon-on-motorcycle-taxi-regulation) | lawyer | unconfirmed |
| L7.2 | **No new motorcycle-taxi operators are being admitted.** LTFRB said so in July 2026, and in October 2026 it denied two big platforms. | LTFRB | rides | unknown | [Hemos PH, 2026-10-17 (secondary)](https://hemosph.com/motorcycle-taxi-accreditation-narrows-after-ltfrb-denies-two-platforms) | lawyer | unconfirmed |
| L7.3 | Cebu coverage: only one operator, in Cebu City. Nothing found covers Bogo or the 4th District. | LTFRB | rides | unknown | [The Freeman, 2026-02-17 (secondary)](https://www.philstar.com/the-freeman/cebu-business/2026/02/17/2508607/motorcycle-taxi-firm-calls-end-fleet-cap) | office | unconfirmed |
| L7.4 | Since 2026-05-01, new TNVS and motorcycle-taxi rider sign-ups are suspended except for franchise holders. Since December 2026, motorcycle-taxi rides booked outside authorised platforms count as colorum. | DOTr / LTFRB | rides | unknown | [Context.ph, 2026-05-01 (secondary)](https://context.ph/2026/05/01/government-halts-new-ride-hailing-and-motorcycle-taxi-sign-ups/); [Manila Times, 2026-12-17 (secondary)](https://www.manilatimes.net/2026/12/17/news/national/ltfrb-cracks-down-on-unauthorized-motorcycle-taxi-bookings-ahead-of-holiday-rush/2492860) | lawyer | unconfirmed |
| L7.5 | Carrying passengers through a goods-delivery app without LTFRB authority is illegal. | LTFRB-7 | rides | none | [The Freeman, 2017 (secondary)](https://www.philstar.com/the-freeman/cebu-news/2017/12/20/1770504/ltfrb-clarifies-angkas-can-only-transport-goods-not-passengers) | lawyer | unconfirmed |
| L7.6 | Tricycles are franchised by each city or town; LTO keeps registration and licences. An app booking tricycles would use operators with a tricycle operator's permit (MTOP) and follow each town's ordinance on zones and fares. | Bogo City council and each town | rides | unknown | [LTO v. City of Butuan](https://lawphil.net/judjuris/juri2000/jan2000/gr_131512_2000.html) | office | unconfirmed |
| L7.7 | No national rule was found for an app that books tricycles. Ask each town whether it needs its own permit or ordinance. | Each town hall | rides | unknown | [LTO v. City of Butuan](https://lawphil.net/judjuris/juri2000/jan2000/gr_131512_2000.html) | office | unconfirmed |
| L7.8 | Tricycles are barred from national highways, apart from stretches the LGU approves where there's no other route. | DILG / LGU | rides | none | [Inquirer (secondary)](https://newsinfo.inquirer.net/1941743/dilg-tricycle-ban-in-national-highways-stems-from-lto-dotr) (link not reachable 2026-12-30) | office | unconfirmed |
| L7.9 | Cars: a TNC needs LTFRB accreditation, and each car a TNVS franchise. Cebu's 2,000 extra TNVS slots show as fully filed. | LTFRB | rides | unknown | [LTFRB MC 2015-015/016/017 (Lawyerly)](https://dev.lawyerly.ph/laws/70877); [LTFRB online franchise portal](https://ltfrb-foa.ph/) | lawyer | unconfirmed |
| L7.10 | Passenger accident insurance (PPAI, through PAMI and similar groups) is required for public utility vehicles. A 2025 draft covers motorcycle taxis. | LTFRB / Insurance Commission | rides | unknown | [LTFRB MC 99-011 (SC e-Library)](https://elibrary.judiciary.gov.ph/thebookshelf/showdocs/10/45477) (link not reachable 2026-12-30); [IC draft, 2025 (scanned)](https://www.insurance.gov.ph/wp-content/uploads/2025/03/IC-Advisory-No.-RS-2025-007_Draft-Circular-Letter-on-the-Interim-Premium-and-Benefit-Coverage-of-Passenger-Personal-Accident-Insurance-PPAI-For-Motorcycle-MC-Taxis.pdf) | lawyer | unconfirmed |
| L7.11 | Penalties for operating without authority: ₱6,000 per motorcycle plus impoundment (JAO 2014-01), and under RA 11659 ₱200,000 per unit and possible jail. Platforms are fined too: one operator was fined ₱555.75M in 2026. | LTFRB | rides | none | [Manila Bulletin, 2023-03-15 (secondary)](https://mb.com.ph/2023/3/15/sc-affirms-constitutionality-of-higher-fines-for-erring-drivers-operators-of-colorum-pu-vs); [ZigWheels, 2026-10-19 (secondary)](https://www.zigwheels.ph/car-news/ltfrb-cracks-down-on-use-of-private-vehicles-for-logistics-services-for-online-marketplaces) | lawyer | unconfirmed |

## 8. Google Play

If the pilot goes through Play (an internal or closed test track), L8.4, L8.5 and L8.7 are needed **before the pilot**, not just the public launch. D-U-N-S (up to 30 days, L8.2) plus the 14-day closed test (L8.3) means starting now.

| ID | Item | Issued by / where | Blocks | Lead time | Source | Confirm with | Status |
|---|---|---|---|---|---|---|---|
| L8.1 | Account type. Google says commercial activity means an organization account. Whether a PH sole proprietorship should register as one isn't stated. | Google Play Console | public launch | unknown | [Choose an account type](https://support.google.com/googleplay/android-developer/answer/13634885) | lawyer | unconfirmed |
| L8.2 | An organization account needs a D-U-N-S number (free from Dun & Bradstreet), plus a name, address, phone, website and contact. | Dun & Bradstreet; Google | public launch | up to 30 days | [Required information](https://support.google.com/googleplay/android-developer/answer/13628312) | none | to do |
| L8.3 | A personal account created after 2023-11-13 needs a closed test with **12 testers for 14 days in a row** before production. The page covers personal accounts only. | Google Play Console | public launch | 14 days + review | [Testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465) | none | to do |
| L8.4 | Data safety form, covering all data collected or shared, third-party SDKs included (Sentry, Expo push). | Google Play Console | public launch | unknown | [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469) | lawyer | to do |
| L8.5 | A privacy policy at a public URL that isn't a PDF, linked in Play Console and inside the app. **There is no public web page for it yet.** | Norte website | public launch | unknown | [User data policy](https://support.google.com/googleplay/android-developer/answer/10144311) | lawyer | to do |
| L8.6 | Account deletion: an in-app path **and a web link** to request deletion. The in-app path is built (F1.15); the web link isn't. | Norte website | public launch | unknown | [Account deletion](https://support.google.com/googleplay/android-developer/answer/13327111) | none | to do (in-app done) |
| L8.7 | Financial features declaration, required for every app. Whether rider credit counts as a financial feature, and so needs an organization account, is open (see L5.5). | Google Play Console | public launch | unknown | [Financial features](https://support.google.com/googleplay/android-developer/answer/13849271) | lawyer | unconfirmed |
| L8.8 | Background location declaration: an in-app disclosure before the prompt, one declared feature, and a video of 30 seconds or less. Android 14+ also needs a foreground service type declaration. | Google Play Console | public launch | review time unknown | [Background location](https://support.google.com/googleplay/android-developer/answer/9799150); [Foreground services](https://support.google.com/googleplay/android-developer/answer/13392821) | none | to do |
| L8.9 | Photo permissions: use the camera or system picker for KYC and receipts. Broad media access needs a declaration. | Google Play Console | public launch | unknown | [Photo and video permissions](https://support.google.com/googleplay/android-developer/answer/14115180) | none | to do (check the build's permissions) |
| L8.10 | No Play billing needed for payment for physical services. Whether rider credit counts as a physical service isn't stated. | Google Play | public launch | none | [Payments policy](https://support.google.com/googleplay/android-developer/answer/9858738) | lawyer | unconfirmed |
| L8.11 | New apps must target Android 16 (API 36). Check what the Expo SDK 58 build targets. | Google Play | public launch | none | [Target API requirement](https://support.google.com/googleplay/android-developer/answer/11926878) | none | to do |
