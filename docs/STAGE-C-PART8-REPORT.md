# Stage C, part 8: reminder for a backup

Status: on staging since 2026-12-29 with the owner's approval, every step of the owner's check on the iPad passed. Accepted by the owner, who also approved the merge into main. Cost: 0 €. No migration, no new service, no library.

## Problem
In the public version the collection exists only on the device. The application did not remember when a backup was made, and it did not ask the browser to keep the data. In the application of the home screen the JSON export used a plain download instead of the share window that the PDF already used.

## What changed
- The page of the collection has a card, «Αντίγραφο ασφαλείας»: the day of the last backup on this device, the number of records that were added, changed or deleted since then, and a button for a new backup.
- The reminder appears 7 days after the first change that is not in a backup, or at once after 25 changes, e.g. an import. An old backup without later changes gives no reminder. An empty collection gives none.
- A JSON backup, and also the import of a JSON file, ends the reminder. After an import the day is the one of the file.
- The JSON export opens the share window in the application of the home screen of an iPad or iPhone. Closing that window does not count as a backup. The export of the account page follows the same way.
- The application asks the browser to keep the data (`navigator.storage.persist`) and says what the answer was.
- A collection that is linked to an account gets no reminder, because it also exists in the cloud.

## What is kept
`collectvista-copies-v1` on the device: the day, the ids of the records and a short mark of the content of each. No names, no amounts. It is not in the backup file and not in the cloud. «Διαγραφή τοπικών δεδομένων» removes it.

## Limits
- The application knows that it gave the file, not that the person kept it. The message asks them to check.
- A backup made before this part, on another device or in another browser is not known, so an existing collection first shows «Δεν υπάρχει γνωστό αντίγραφο».
- Safari and the application of the home screen keep separate collections and separate reminders.
- The reminder is visible only when the application is open. There are no notifications.
- The browser may refuse to keep the data, and its promise does not cover a broken or lost device.
- A backup does not hold photographs.

## Tests
2026-12-28: 376 automated tests passed (106 Node, 16 Python, 147 database, 107 browser), 0 failed. The automated tests use a simulated share window. The owner's check on the iPad (staging: private tab, and the application of the home screen with the real share window) passed, all five steps. Android was not reported.

## Public release, 2026-12-29
main bc9acb7. Before the release: 166 automated tests passed on the merged public version (106 Node, 16 Python, 44 browser). A simulated update from the previous public version kept every stored record identical, an old backup was restored, and the application, the new card with its backup, the reports and the Numista import worked offline. After the release the comparison of the 97 files was repeated until three in a row found 0 differ. The pages of accounts, marketplace, AI and photo storage are not in the public version. The owner's check of the public site is still to come.
