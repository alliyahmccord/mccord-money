# Running McCord Money

## Release
1. Change the files, then run `node tools/release.mjs 5.0.1` with the next number. It stamps the version and writes `sw.js` with a fingerprint of every file.
2. Run the tests in the README.
3. Merge to `main`. GitHub Pages publishes it at the same address.

Any change to a published file needs a new stamp. Phones refuse a release whose files do not match and keep the version they have.

## How phones update
The app checks when it opens and when it returns to the front. A new version downloads completely first. It starts by itself just after opening if nothing is being edited; otherwise an **Update now** banner waits. iOS decides when web apps may run, so nothing happens while the app is closed.

Do not change: the address, `start_url`, `scope`, `id`, or the location of `sw.js`.

## Roll back
Restore the older app files in a **new** commit and stamp a **higher** version number. Keep `sw.js` in place: phones that have it need it to receive the rollback. Version 5.0.0 is commit `76d7c32`. The tag `recovery-before-ons2` (commit `4713659`) is version 4.5.2, which has no `sw.js`. To return to it, keep the current `sw.js`, `boot.js`, `updates.js` and release tool, and revert the other changes. Version 4.5.2 reads records saved by version 5, but shows an every-other-month bill monthly.

## Recover data
- **Undo**: More › Activity and undo. Latest change only.
- **Recovery copies**: Settings › Recovery copies on this device. Daily, and before every import or restore.
- **Backup file**: Settings › Restore a backup file. Shows what is inside before replacing anything.
- **App will not start**: the repair button downloads the app files again. It does not touch records or sign-in.

## Record format
`households/mccord` holds one record. Version 5 only adds fields (`schema`, `payments`, `receipts`, `contributions`, `watch`, `corrections`, `people`, and optional details on existing items). Nothing is converted on opening, so both phones can be on different versions. Since 5.2.0, `cashSnapshot.waiting` lists payments the bank had not taken when the balance was entered; `cashSnapshot.amount` already has them subtracted, so older versions show the same starting number.

## Access rules
Signed-out reads are refused. Who can read when signed in is set in the Firebase console under Firestore › Rules, and is not stored here. Compare it with `firestore.rules.example`. Also turn off open sign-ups under Authentication › Settings › User actions.
