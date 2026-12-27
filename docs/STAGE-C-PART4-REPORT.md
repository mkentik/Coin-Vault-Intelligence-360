# Stage C, part 4: reports

Status: on staging since 2026-12-27 with the owner's approval; every step of the owner's check on the iPad passed. Accepted by the owner that day, who also approved the merge into main. Cost: 0 €. No migration, no new field, no new service, no request from the page.

## What it adds
A page `/report/`, opened from «Αναφορές» under the collection. It reads the collection of the device and never writes it.
- **What is missing:** for owned records without a cost, an estimate, a purchase date, a source, documents or (coins, bars, gems) a certificate. A name opens the record for editing (`/app/#edit=<id>`).
- **Purchases and sales:** totals and a CSV, for all years or one. One line for each purchase and each sale. Greek files use semicolons, decimal commas and day/month/year; English files use commas, points and YYYY-MM-DD.
- **Inventory for print or PDF:** owned records by category, with totals. The member chooses whether the cost, the purchase and provenance, and the notes are included. The name of the owner is optional and is not saved. Always white paper.

## Rules
- Wishes are in no report. Sold records are only in purchases and sales.
- An unknown sale price stays empty and is not counted. A cost or estimate of 0 is printed as a dash and counted as missing, because the collection cannot tell a gift from an unknown amount.
- An entry without a date belongs to no year; the page says how many there are.
- A CSV text that starts like a formula is disarmed.
- The page says that the estimates are the owner's, that the inventory is not an expert valuation, and that the CSV is not a tax document.

## Limits
- No photographs in the inventory.
- «Αποθήκευση PDF» makes the file on the device. Its pages are pictures, so the text cannot be searched or copied. «Εκτύπωση» gives a PDF with text, where the browser can print.
- Records with a quantity are one line. No tax is calculated.

## Rollback
The previous pages read the same collection. Nothing to undo.

## Tests
344 automated tests passed locally on 2026-12-27: 82 Node, 16 Python, 147 database, 99 browser (Chromium). No check on a real device yet.

## The owner's check on staging, 2026-12-27
Steps 1 to 5 passed on the iPad. Step 6 failed: in the application opened from the home screen, nothing was printed or saved as PDF. The print command of a page does nothing there. Correction: a PDF made on the device (`pdf.mjs`) and handed to the share window, which can save or print it. The CSV goes the same way there, and the print button is hidden. The correction is tested in Chromium with a simulated home screen application, and is on staging since 2026-12-27 with the owner's approval. The owner's second check on the iPad passed on 2026-12-27, all steps: PDF, print and CSV from the home screen application, and both buttons in Safari.
After the correction, the affected suites passed again: 84 Node, 16 Python and 36 browser tests of the public pages. The database and account suites were not repeated, because the correction touches only the reports page.

## Public release, 2026-12-27
main 9d9233a. Before the release: 137 automated tests passed on the merged public version (84 Node, 16 Python, 37 browser). A simulated update from the previous public version kept the collection identical, an old backup was restored, and the reports worked offline. After the release: 91 files, 0 differ; `/terms/`, `/market/`, `/ai/`, `/storage/`, `/privacy-policy/` and `/valuation/` answer 404. The owner's check of the public site on the iPad passed, all steps. Android was not reported.
