# Stage C, part 4: reports

Status: on staging since 2026-12-27 with the owner's approval, waiting for the owner's check on a device. Not on main. Cost: 0 €. No migration, no new field, no new service, no request from the page.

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
- The PDF is made by the print window of the device. It was tested with Chromium only, not on an iPad or when the application is opened from the home screen.
- Records with a quantity are one line. No tax is calculated.

## Rollback
The previous pages read the same collection. Nothing to undo.

## Tests
344 automated tests passed locally on 2026-12-27: 82 Node, 16 Python, 147 database, 99 browser (Chromium). No check on a real device yet.
