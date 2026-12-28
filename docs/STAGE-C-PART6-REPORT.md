# Stage C, part 6: old estimates and Excel files

Status: on staging since 2026-12-28 with the owner's approval; every step of the owner's check on the iPad passed that day. Accepted by the owner that day, who also approved the merge into main. Cost: 0 €. No migration, no new service, no library.

## Old estimates
- A record keeps the day on which its value was checked (`valued_on`, «Έλεγχος αξίας στις»), in the details of the item, so it travels with sync and backups.
- A new amount gets today's date, unless another date was typed. A change of another field does not renew it. «Έλεγξα την αξία σήμερα» confirms an unchanged amount, for one record or, under «Επιλογή πολλών», for many.
- `/report/`, «Τι λείπει»: estimates older than 6, 12 or 24 months, the oldest first, and separately the estimates without a date.
- Records from before this part have no date. The application does not invent one.

## Excel files
- The import also reads `.xlsx`, on the device (`xlsx.mjs`): the first visible sheet, a header below a title, dates, and the stored results of formulas. After that the same checks and the same preview as for a CSV apply. A problem names the row number of the Excel file.
- Amounts that are real numbers are rounded to cents. A text such as `1.500` stays ambiguous and is reported.
- Limits: 2 MiB, 40 MB unpacked, 10,000 rows, 100 columns. An old `.xls`, a file with a password, or a browser without `DecompressionStream` (Safari before 16.4) gets a message to save as `.xlsx` or CSV.

## Numista
The owner supplied a real export (CSV and Excel) on 2026-12-28. It is not in this repository; `tests/numista.test.mjs` uses its column names with invented coins. `numista.mjs` recognises the English export by its headers and turns it into columns that the import knows:
- `Currency` is the currency of the coin, not of the payment. Before this correction it made the import refuse most rows.
- Two columns are called `Weight` and two `Grade`. The weight of the member's piece wins over the one of the catalogue, and the grade of a slab over the general one. The other value goes to the notes when it differs.
- `Gold (.9167)` becomes metal gold and purity 916.7. Plated, mixed and unknown compositions are not guessed: the text goes to the notes.
- The Gregorian year is used. A range, and a different year on the coin, go to the notes.
- `Storage location` becomes a tag. The comments, references, size, ruler and the rest go to the notes. A round shape and a length equal to the diameter are left out.
- `Buying price (EUR)` and `Estimate (EUR)` are the cost and the estimate. In another currency they are kept only as a note.
- Every record goes to the category that the member chose, also medals and rounds.

Result with the owner's files: 368 rows, 0 problems, the same records from both files, and totals equal to the file. 27 rows look the same as another one; the page now explains that they are added only when the member includes them.

## Limits
- Only the English export of Numista is recognised. In another language the columns are matched by hand.
- An imported estimate has no date, because the export does not say when it was made.
- A device that still runs an older version refuses a backup or a synced record with the new field, until it updates. Nothing is lost.
- The fixture `tests/fixtures/spreadsheet.xlsx` holds invented records and was saved by LibreOffice. A file saved by Microsoft Excel itself was not tested.

## Rollback
Removing the field from the code would make stored records with `valued_on` unreadable. Hide the inputs and keep the field.

## Tests
366 automated tests passed locally on 2026-12-28: 99 Node, 16 Python, 147 database, 104 browser (Chromium). The owner's check on the iPad (staging, private tab, the owner's own Numista file) passed, all six steps, with 368 records. Android was not reported.

## Public release, 2026-12-28
main f661339. Before the release: 156 automated tests passed on the merged public version (99 Node, 16 Python, 41 browser). A simulated update from the previous public version kept the collection identical, an old backup was restored, and the owner's Numista file was read offline (341 new, 27 alike, 0 problems). After the release two comparisons in a row found 96 files, 0 differ. The pages of accounts, marketplace, AI and photo storage are not in the public version. The owner's check of the public site on the iPad passed, both steps. Android was not reported.
