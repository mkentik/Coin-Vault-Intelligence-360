# Stage C, part 1: collection tools

Status: built and tested locally on 2026-12-24; on staging since 2026-12-25 with the owner's approval; the owner reported on 2026-12-25 that all six steps of the check on the iPad passed and accepted it. Accepted by the owner. On main since 2026-12-26, with accounts, invitations, photographs, marketplace and AI switched off. Cost: 0 €. No migration, no new service.

## What it adds to «Η συλλογή μου»
- **Purchase:** quantity, date, from whom, shipping and fees. The cost and the estimate are for the whole quantity.
- **Sale:** price (required), date, shipping and fees, profit or loss. A sold item stays in the history and leaves the totals of the collection.
- **Wish list:** a wish is not counted in the collection. The button «Το αγόρασα» opens it as a purchase.
- **Tags and filters:** list, category and tag, together with the search.
- **Chart:** value by category, from the member's own estimates, for what they own now.

## How it is stored
The new fields live in `details` of an item (`COMMON` in `public/assets/records.mjs`), so sync, conflicts and backups carry them without a change of the database. Listings and AI requests do not read them. Items and backups from before stay valid: an item without `status` is owned.

## Rules
- Net result of a sale = sale price − sale fees − purchase cost − purchase fees, before tax. Sums are made in whole cents.
- A sale without a price is counted as unknown, never as zero.
- Returning a sold item to the collection asks first, because the sale details are erased.

## Limits
- The sale of a part of a quantity is not supported: the member splits the item into two records.
- A page of the previous version refuses items that hold the new fields and does not overwrite them. It must be reloaded.
- The CSV import does not read the new fields yet.
- One currency, the euro.

## Rollback
Going back to the previous pages is safe for the data, but those pages refuse a collection that already holds new fields. Export a JSON backup first.
