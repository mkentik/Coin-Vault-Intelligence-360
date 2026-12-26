# Stage C, part 2: more collection tools

Status: on staging since 2026-12-25 with the owner's approval, the owner reported that all six steps of the check on the iPad passed (steps 1 to 5 on 2026-12-25, the value history on 2026-12-26). Accepted by the owner. On main since 2026-12-26, with accounts, invitations, photographs, marketplace and AI switched off. Cost: 0 €. No migration, no new service.

## What it adds
- **Sale of a part:** a record with a quantity above 1 asks how many were sold. The record is split in two: what stays (same id, photographs, cloud history) and what was sold (new record). Cost, estimate and purchase fees are shared by pieces in whole cents.
- **CSV import:** list, purchase date, from whom, fees, tags, sale price, sale date, sale fees. A quantity becomes separate records (as before) or one record with a quantity.
- **Many records at once:** select what is shown, add or remove a tag, delete. A record that a filter hides is never changed.
- **Possible duplicates:** a choice in «Εμφάνιση» when some exist: owned records with the same category, name, year, mint, serial and certificate number. Nothing is deleted or merged automatically.
- **Value history:** cost and estimate of what is owned, one point for each day with a change, drawn as steps.

## Value history: where it is
Key `collectvista-history-v1` in the browser (`public/assets/history.mjs`) and the field `history` of the JSON backup. Older versions of the page ignore the field. It is not sent to the cloud. It is erased with «Διαγραφή τοπικών δεδομένων» and when a member signs out and removes the collection; the question says so. At most 800 points; older months keep their last day.

## Rules
- Dates in a CSV are day/month/year or YYYY-MM-DD. If one date of a column can only be month first, the rows with such dates are reported and not imported.
- A CSV row with a sale price or a sale date and no list is a sale.
- A sale before its purchase is refused.

## Limits
- Each device has its own value history. It starts on the day of this version; earlier days are not invented.
- Two records that were split are not joined again automatically.
- CSV import works only in a collection that is not linked to an account, as before.
- More than five deletions wait for a confirmation on the account page before they reach the cloud, as before.
- One currency, the euro.

## Rollback
The previous pages read the same collection. They ignore the value history.

## Public release
On main since 2026-12-26 (merge dfc3854). The owner reported that all four steps of the check of the public page on the iPad passed. The new tools have not been checked on an Android device.
