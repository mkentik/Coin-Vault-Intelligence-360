# Stage C, part 6: old estimates and Excel files

Status: built and tested locally, waiting for the owner's approval for staging. Not on staging. Not on main. Cost: 0 €. No migration, no new service, no library.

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
Numista does not publish the column names of its export, and no real file was available. Only the common names are matched automatically; the member matches the rest in the preview. The names will be added when the owner supplies a real export without personal details. Compatibility with a Numista export is not claimed until then.

## Limits
- A device that still runs an older version refuses a backup or a synced record with the new field, until it updates. Nothing is lost.
- The fixture `tests/fixtures/spreadsheet.xlsx` holds invented records and was saved by LibreOffice. A file saved by Microsoft Excel itself was not tested.

## Rollback
Removing the field from the code would make stored records with `valued_on` unreadable. Hide the inputs and keep the field.

## Tests
361 automated tests passed locally on 2026-12-27: 95 Node, 16 Python, 147 database, 103 browser (Chromium). No check on a real device yet.
