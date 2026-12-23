# V6.0 scope, release gates and profit-first strategy

## Reference and scope
Use the existing research deliverable (12 competitors: Numista, Colnect, CoinSnap, Coinoscope, MA-Shops, VCoins, Catawiki, Delcampe, eBay, Collectr, WorthPoint, Coingram):
[CoinVault_V6_Competitive_Intelligence_2026-12-22.md](https://chatgpt.com/library?file_id=libfile_57c171f8fc2881919e13b66062c2b6a3&account_id=personal).
Use the earlier V3 development pack as reference, not as permission to overwrite the previous app. The following is a starter implementation map, not a claim that the full earlier specification has been implemented or that these features are globally unique.

| Module | Alpha status | Gate |
|---|---|---|
| Public website | 13 static pages | public release review |
| Encyclopedia | initial six topic summaries and search | expert-reviewed catalog, sources |
| Blog | four initial original draft articles | editorial review, CMS, translations |
| Books | Gumroad link; placeholder illustration | owner cover approval |
| Social Community | exact Facebook, TikTok, Instagram outbound links | member opt-in and moderation |
| Collection Vault | local CRUD/search, 11 categories with category fields and calculators on typed numbers (docs/CATEGORIES.md) | device QA and supabase integration |
| Backup/restore | JSON file export/import | restore QA and cloud backup |
| Portfolio overview | count, total cost, user estimate | historical valuation |
| Sale calculator | manual price, fee and cost calculation | integrate real fee schedules |
| Coin ID | planned | rights-cleared reference data |
| Banknote ID | planned | rights-cleared reference data |
| Stamps and other collectibles | registration fields in the Vault; no identification or price data | category-specific identification and data sources |
| Image recognition | planned | budget / benchmark |
| Variant and rarity | planned | sourced reference / uncertainty |
| Grading assistant | planned | no guarantee or certification |
| Authenticity/provenance | planned | expert review; proof limitations |
| Valuation intelligence | user-typed sales with sources, range and confidence, accepted on staging, not on production; no catalog or shared price data (docs/PHASE4-REPORT.md) | source licenses for shared data |
| Price watch and trends | planned | licensed dated series |
| Public accounts | step 1 prepared on staging, sign-up closed (docs/ACCOUNTS-STEP1-REPORT.md) | own database, email service, final legal texts, owner approval |
| Marketplace | public page informational; closed sandbox with test listings accepted on staging, no payments (docs/PHASE5A-REPORT.md) | verified sellers, moderation, legal |
| Photos, storage and sync | staging, all switches closed until the administrator opens them; simulated packages; free 1 GB only (docs/PHASE5A1-REPORT.md) | accepted by the owner on staging 2026-12-23; paid storage approval before any plan is sold, retention period |
| Offers/messages | in the staging sandbox only, accepted | abuse prevention, privacy |
| Trust Passport | planned | identity vs proof-of-possession vs expert authentication |
| Subscription/credits | proposal only | ledger and payment tests |
| Profit Protection Engine | accepted on staging with simulated providers, not on production; external spend disabled (docs/PHASE3-REPORT.md) | provider terms, real budget approval |
| Admin & moderation | planned | separate role enforcement, audit |
| Referrals/regional pricing | planned | fraud, cost and legal |
| Native app distribution | planned | Android then iOS |

## Price proposal for review
Historical record. The Community Free Edition (docs/COMMUNITY-FREE-ROADMAP.md) replaced this table, the credits and the Discovery Pass on 2026-12-23. Do not show or enable them.

| Plan | Monthly | Annual (proposed) | Monthly credits (proposed) |
|---|---:|---:|---:|
| Starter | €2.99 | €29.99 | 15 |
| Collector | €4.99 | €49.99 | 35 |
| Intelligence | €8.99 | €89.99 | 80 |
| Dealer | €19.99 | €199.99 | 180 |

The latest explicit numeric price specification is used. Annual plans have monthly credit release (not annual lump-sum), no automatic extra charges, no real billing in Alpha. Discovery Pass: 7 days, 3 credits, total external AI cost target at most €0.03 only after funded budget is available. If no funded budget, demo/cached lawful results only, clearly labeled. No card or auto-conversion during alpha. Pricing, VAT, credit rollover and refunds subject to legal and margin validation before launch.

## Economics and safety
Contribution = amount collected less consumption tax payable, payment fees, actual metered AI/data/hosting/storage cost, variable support/fraud/refund reserve, referral expense and other variable costs. Net business profit also deducts fixed operating, accounting, compliance, insurance, development and applicable income-tax costs. Positive first subscriber contribution cannot guarantee positive total business result. No promise of zero legal fixed costs.
- No external billable call enabled; initial actual AI budget is €0.
- Target trial max is not a vendor guarantee. Require stress test with concurrency, abuse and provider rate updates. Example trial acquisition costs must include trials that never convert: at 5% conversion and €0.03 per completed trial, AI trial allocation alone is €0.60 per converted subscriber. This is hypothetical, not a forecast.
- Authoritative all-in budget ledger with atomic reserve/settle, idempotency, cost ceiling per request, user/day/month and global caps, audit logs, fail closed and switch. Credits are a usage entitlement, not an unrestricted promise of expensive processing.
- Prefer deterministic client computation, lawful cache, catalog lookup and no-cost education before AI. Separate user-private data from shared cached reference.
- Avoid copying proprietary data; source registry records license, attribution, retention, rights and allowed usage. No uncontrolled scraping.
- Trust is layered. A verified identity does not prove a coin is genuine, and a seller verification cannot eliminate fraud. Do not publish raw ID scans. No actual payments until payment-provider onboarding and applicable regulations reviewed.
- For release, complete GDPR privacy / DPA / retention / deletion / processor inventory, security testing, marketplace duties, moderation, consumer terms, tax and disclosure review.
- Use organic search after editorial & publication review, social show-and-tell, book link and original educational content. Do not promise traffic or conversion. Track opt-in referrals and actual acquisition economics before offering rewards. No automatic posting on third-party accounts.
- Free tiers are usage-limited services, not a guarantee of lifetime free availability, a waiver of commercial terms, or a final legal review. See README for official sources and verify current applicable terms before deployment.
