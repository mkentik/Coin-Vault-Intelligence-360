# CollectVista 360 V6.0 – Claude Code development instructions

Brand: CollectVista 360; tagline: Your World of Collectibles. Keep existing technical identifiers, URLs, storage keys, backup formats and account data for backwards compatibility. Do not claim trademark registration.

## Current approved direction (2026-12-23): Community Free Edition
This section overrides the older commercial/native roadmap below. Browser and PWA only for the initial release. No subscriptions, sales commissions, paid listing boosts, platform-funded live AI, paid storage or store publication. Keep the historical plans and ledgers as internal compatibility records, not benefits to advertise. Marketplace, sign-up, actual provider AI and donations remain disabled until their own security, cost and legal gates pass. User-funded AI is optional and cannot be billed via the platform's API keys. Preserve all earlier features and review the next development gates in `docs/COMMUNITY-FREE-ROADMAP.md`. Stage A is on staging (`phase2-auth-vault`) since 2026-12-23 and accepted by the owner; its code is on main since 2026-12-23 with accounts, photos, marketplace and AI switched off: read docs/COMMUNITY-FREE-STAGE-A-REPORT.md first. Migration 11 gives every account the one entitlement `community` and closes every way to buy, assign or try a plan. Old plans, ledgers and photographs stay as history. Hybrid storage (migration 12, on staging and accepted by the owner on 2026-12-23; code on main, switched off): read docs/HYBRID-STORAGE-REPORT.md. Thumbnails of up to 30 KB go to the cloud, normal photographs stay in IndexedDB, larger copies are optional and need room. Limits are in `media.settings`: 800 MB notice, 900 MB thumbnails only, 950 MB absolute block for all buckets, temporary files and reservations together; 600 KB kept for each of 1,000 members; up to 12.5 MB for each account (migration 13, owner's decision of 2026-12-23). The gate `community_accounts` stays at 100 until the owner raises it. Never delete a device's only copy of a photograph without a clear question. The pages must say that the space is shared. Invitations by personal link (migration 14, Edge Function `access`, switch `invites`) are on staging; every step of the owner's check there was confirmed in the server logs on 2026-12-24 and the owner accepted them that day; not on main: read docs/INVITATIONS-REPORT.md and docs/PILOT-STUDY.md. Invite no real member while the legal texts are drafts. Do not merge into main or publish without the owner's approval. Stages B to F are not authorised.

## Mission
Build an original Greek-first, multilingual-ready collector platform: public website, knowledge, editorial content, the Captain Collector community, local/cloud vault, evidence-based valuation, verified marketplace and paid AI tools. Browser/PWA first; Android second; Apple/iOS native last. Preserve the existing repository. The older price direction was €2.99 / €4.99 / €8.99 / €19.99 monthly; the Community Free Edition above replaces it. The proposed annual prices and entitlement limits are in docs/V6-SCOPE-AND-GATES.md; not contractual until verified and approved.

## Operating rules
- Begin by inspecting README, files, git status, branches, existing architecture, schema, tests, and current functionality. Keep existing working features. Work on a separate branch; never force-push, discard changes, delete customer data or overwrite prior implementations.
- Do not use any paid infrastructure, purchase domain, enable card charges, commit secrets or launch a public production marketplace without the owner's explicit approval.
- Do not present mock data as authentic, identity-verified or live. Do not copy competitors' interfaces, scrape or redistribute proprietary images/descriptions/price data without authorization.
- User input and source records are untrusted. Validate server-side, deny by default, protect from XSS, CSRF, auth bypass, IDOR, abuse and unsafe uploads. Keep the service role/API secrets on the server only.
- Follow scope/gates document. Do not report a module as implemented before its acceptance tests pass. No automatic provider upgrades, and never permit chargeable calls if an authoritative budget cannot be reserved.
- Each phase: inspect, propose changes, implement, run targeted and regression tests, review errors, record limitations, state costs, provide release notes and stop for review. Avoid premature rewrites and unnecessary dependencies. Use UTC for server event timestamps, ISO currency amounts and integer minor units for financial ledgers.

## Phase 0 – baseline existing repository
Identify whether there is an existing CollectVista 360 (formerly CoinVault Intelligence) application. Map this starter's compatible pieces, keep its existing features and save a recovery point. If it is a separate blank repository, install this starter as-is. Report discrepancies with the V6 research and earlier V3 specifications. Never invent the previously agreed feature list; ask for the reports if unavailable.

## Phase 1 – static web, local Vault and iPad preview
Build and test this package. Verify each navigation link, exact external URL, accessible controls, data entry/edit/delete/filter/export/import, corrupted backup rejection, offline installation/update and data persistence on iPad Safari; check Chrome Android and desktop. No remote AI/API requests; no credentials; no real payments. Do not publish without approval. Use Cloudflare static assets if requested and confirmed. Ask owner for authentic book cover, article author review, brand assets and actual existing repo details only if necessary. Stop after acceptance.

## Phase 2 – authentication, account and RLS (locked until approval)
Supabase staging project, least-privilege RLS on every user table, policies for owner/admin separation, private storage, tested signed URLs, data export/erasure and account lifecycle. Build a robust migration and rollback. Auth email delivery requires separate feasibility, quota and cost validation. Do not claim zero cost forever. Do not send marketing email without valid consent.

## Phase 3 – Profit Protection Engine (no live AI before tests)
Atomically reserve EUR micro-units for projected worst-case charge in a server-side transaction; reserve also per-user and global caps. Include retries, token/output/image unit ceilings, currency buffer, tax/provider overhead where applicable. Use idempotent request IDs, ledger settlement, fail-closed routing, reconciliation and emergency kill switch. Maintain immutable credit/spend ledger and audit access. Default global externally billed AI allowance zero. Demo/static/cached lawful answers first, cheaper validated route second, premium opt-in only after cost ceiling and entitlement allow it. Trial credits 3, 7 days, max external AI cost target €0.03 total. Cap actual provider affordability; prevent parallel calls and trial abuse. Simulate all providers and race conditions before enabling live charges.

## Phase 4 – catalog and valuation
Implement source registry, rights/licensing, provenance, source URLs, dates, currency conversions, comparable condition/grade, fees, asking/sold separation, confidence and missing-data behavior. No generic hallucinated market prices. Build lawful user-entered comparable workflow first. Recognition suggestions never imply authenticity and grading is not certification.

## Phase 5 – marketplace, identity and messaging
Staged private sandbox; independent identity, proof-of-possession and professional authentication states. Public seller status and sale receipts redact personal data. Moderation/report/block, offers, message privacy, rate limits, verified-sale history, dispute handling and notifications with consent. Use a regulated payment provider for real transactions and verified onboarding as appropriate, not an internally held escrow balance. Check applicable VAT, consumer law, GDPR, marketplace obligations, prohibited items, export and cultural-property restrictions. Perform security and fraud review and cost validation before accepting real sellers/purchases.

## Phase 5A.1 – photographs, storage and synchronisation (accepted on staging; code on main with the pages switched off)
Read docs/PHASE5A1-REPORT.md first. All photo bytes pass through the Edge Function `media`; the bucket `media` stays private and without storage policies. Limits live in the schema `media` and are enforced there under one lock, never in the browser. Sizes are whole bytes, 1 MB = 1,000,000. `public/assets/image.mjs` and `supabase/functions/media/image.mjs` must stay identical. Do not enable R2 or raise the 950 MB platform cap (900 MB before migration 12) without the owner's explicit approval. Never delete a member's photographs because a plan or package ended. The pages appear only with `"media": true` in config/supabase.public.json. Do not claim end-to-end encryption.

## Phase 6 – commercial access, growth and native apps
Validate contribution margin per plan incl. annual discounts, refunds, abuse, taxes, support and paid providers. Registration/referral/regional pricing only with fraud controls and opt-in. First subscriber contribution margin is not business-wide net profit. Owner approves public commercial launch, pricing and service commitments. Then package Android from stable PWA/back end, Apple last after distribution costs and payment rules reviewed.

## Test commands
```bash
python3 scripts/build.py
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
```
Report automated and manual tests separately; do not mark untested devices or real deployments as pass.
