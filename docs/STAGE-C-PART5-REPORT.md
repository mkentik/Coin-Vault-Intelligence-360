# Stage C, part 5: auction and grading calculators

Status: on staging since 2026-12-27 with the owner's approval; every step of the owner's check on the iPad passed that day. Accepted by the owner that day, who also approved the merge into main. Cost: 0 €. No migration, no new field, no new service, no request from the page.

## What it adds
A page `/calculators/`, opened from «Υπολογιστές» under the collection. It does not read or change the collection and keeps nothing.
- **Auction:** hammer price, buyer's premium, platform fee, VAT on the fees and on the hammer price, delivery, import charge and, for another currency, the units for 1 €. It shows each part, the final cost, and the highest bid whose final cost stays within an amount.
- **Grading:** the price today, the costs, the selling fee and up to four scenarios with a price and a chance. It shows the difference of each scenario from selling the item as it is, the sale price that covers the costs, and the average difference when the chances add up to 100%.

## Rules
- No percentage, price or chance is suggested. An empty field counts as 0; text that is not a number is an error, not 0.
- Whole cents. The highest bid is found to the cent; the member chooses the bid step below it.
- The import charge is calculated on hammer price, fees and delivery, without the VAT of the house. The page says that customs decides the actual amount.
- The page says that the grade is not predicted, and that taxes and waiting time are not included.

## Limits
- One percentage for the buyer's premium: houses with steps (for example a lower percentage above an amount) need the average percentage.
- Some houses include VAT in the premium: then the VAT field stays empty.
- One percentage for import: VAT and duty together. Nothing is saved, so a reload empties the page.

## Rollback
Remove the page and its link. No data is involved.

## Tests
353 automated tests passed locally on 2026-12-27: 89 Node, 16 Python, 147 database, 101 browser (Chromium). The owner's check on the iPad (staging) passed, all six steps. Android was not reported.

## Public release, 2026-12-27
main b877b68. Before the release: 143 automated tests passed on the merged public version (89 Node, 16 Python, 38 browser). A simulated update from the previous public version kept the collection identical, an old backup was restored, and the calculators worked offline. The files of the public site were compared with the code after the release; Cloudflare served a few old files for up to a minute, then two comparisons in a row found 94 files, 0 differ. A device that updated in that minute can hold an old file for offline use until the next release; online it always gets the new one. `/terms/`, `/market/`, `/ai/`, `/storage/`, `/privacy-policy/` and `/valuation/` answer 404. The owner's check of the public site on the iPad passed, all steps. Android was not reported.
