# Stage C, part 7: unknown amounts

Status: on staging since 2026-12-28 with the owner's approval, every step of the owner's check on the iPad passed. Accepted by the owner, who also approved the merge into main. Cost: 0 €. No migration, no new service, no library.

## Problem
A record needs a number for cost and estimate, so a missing amount was kept as 0. A coin bought for 400 € without an estimate showed a loss of 400 €, and the totals compared costs with estimates that did not exist.

## What changed
- An amount of 0 now means unknown («Άγνωστο»). No profit or loss is computed from it.
- A real zero, e.g. the cost of a gift, is possible: the member types 0. An empty field means unknown. The record keeps this in `details.true_zero` (`cost`, `value` or `both`). Only a typed zero sets it; an amount or an empty field removes it.
- The form starts with empty amounts instead of 0, and the two amounts are no longer required.
- The page of the collection has a new total, «Κέρδος ή ζημία», only from the records with both amounts, and says how many they are. The other totals say how many amounts are unknown.
- A sale with an unknown purchase cost has no result and is counted separately.
- `/report/`: unknown amounts are counted, «Άγνωστο» in the inventory and in the PDF, and an empty cell in the CSV for the accountant. A real zero is not listed in «Τι λείπει».
- CSV and Excel import: an empty amount, and also a 0, is unknown. The old text about it is no longer added to the notes. Our own CSV export keeps the real zeros in the column `true_zero`.

## Existing collections
- Nothing is written when the page opens. Records with 0 show «Άγνωστο» from now on.
- The application cannot know which old zeros were real, e.g. gifts. The member opens such a record, types 0 and saves.
- A cost of 0 on a sold record hides the profit of that sale until the member confirms the zero.

## Limits
- A device with an older version refuses a backup or a synced record that has `true_zero`, until it is updated.
- The value history adds only known estimates, so its line rises when a missing estimate is filled in.

## Tests
2026-12-28: 370 automated tests passed (102 Node, 16 Python, 147 database, 105 browser), 0 failed. The owner's Numista file, which is not in this repository: 368 records, 0 problems; 221 have both amounts, 133 have no estimate and 36 no cost. The owner's check on the iPad (staging, private tab, the owner's Numista file) passed, all six steps. Android was not reported.

## Public release, 2026-12-28
main a23ef3a. Before the release: 160 automated tests passed on the merged public version (102 Node, 16 Python, 42 browser). A simulated update from the previous public version kept every stored record identical, an old record with a cost of 0 was then shown as unknown, an old backup was restored, and the application, the reports and the Numista import worked offline. After the release two comparisons in a row found 96 files, 0 differ. The pages of accounts, marketplace, AI and photo storage are not in the public version. The owner's check of the public site on the iPad passed. Android was not reported.
