# Stage C, part 3: other currencies, provenance, CSV import with an account

Status: on staging since 2026-12-26 with the owner's approval, the owner reported on 2026-12-26 that all five steps of the check passed. Accepted by the owner. On main since 2026-12-26, with accounts, invitations, photographs, marketplace and AI switched off. Cost: 0 €. No migration, no new service, no external request.

## What it adds
- **Purchase in another currency:** currency (24 choices), amount, rate (how much 1 € bought). The amount and the rate give the cost in euros. Euros typed as the cost give the rate. The euro amount stays the one that every total uses. No rate is looked up. Choosing another currency empties the rate.
- **Provenance:** previous owners or collections (500 characters), auction, lot, auction date, receipts and documents held (300 characters). The form and the card say that it is the member's own statement and does not prove authenticity.
- **CSV import into a collection that is linked to an account:** the sync must finish first, without conflicts, so that duplicates and the limit of 1,000 records are checked against the whole collection. The records can be added only after the button of the JSON backup was pressed. They are added, never replaced, and reach the cloud with the normal sync.
- **CSV columns:** original currency, original amount, exchange rate, provenance, auction, lot, auction date, receipts. Without a cost in euros, the cost comes from the amount and the rate of the same row.

## Rules
- A purchase in another currency needs the currency, an amount above 0 and a rate, or the euros. Otherwise it is not saved, and a CSV row is reported.
- A `currency` column with another currency is still refused, as before: such an amount is never taken as euros.
- A sale of a part shares the original amount by pieces, like the cost.
- A provenance text of a CSV that is too long stays in the notes.
- The details of one record have at most 4,000 characters in the database. The form checks it before saving.
- Listings and AI requests do not receive these fields.
- Signed out, or signed in with another account, a linked collection does not accept a CSV import.

## Limits
- The estimate, the fees and the sale stay in euros.
- The page cannot see whether the device really saved the backup file; it only knows that the button was pressed.
- An import has no undo button. The way back is the JSON backup, or the selection of many records.

## Rollback
No migration to undo. The previous pages refuse a collection that holds the new fields: nothing is erased, but it is not shown until this version returns.

## Tests
339 automated tests passed locally on 2026-12-26: 78 Node, 16 Python, 147 database, 98 browser (Chromium). After the last change (shorter labels and line breaks on the card) the Node, Python, phase 1 and CSV browser tests ran again; the database and the account tests did not. The owner's check on the iPad passed on 2026-12-26; a check on Android was optional and was not reported separately.

## Public release
On main since 2026-12-26 (merge 6a0e437). The owner reported that all steps of the check of the public page passed. The reply did not name the devices, so Android is not recorded as checked.
