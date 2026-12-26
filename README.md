# mccord-money
Private household budgeting app. Static files on GitHub Pages, sign-in and one shared record through Firebase. No build step and no dependencies.

**This repository is public. Never commit household figures, names of accounts, backups or import files.** Tests use made-up data only.

| File | What it does |
|---|---|
| `engine.js` | The only place money and dates are calculated |
| `app.js`, `plan.js`, `ui.js` | Screens, forms, saving and syncing |
| `visuals.js` | Spending dial, check glasses, money river and other pictures. Draws only what `engine.js` calculated |
| `corrections.js`, `review.js` | Private imports, read from a file on the device |
| `local.js` | Offline copy and recovery copies on the device |
| `updates.js`, `sw.js`, `boot.js` | App updates, offline files, repair screen |
| `docs/OPERATIONS.md` | Releasing, rolling back, recovering data |

## Test
```
node --test tests/engine.test.mjs
node tools/release.mjs --check
FIREBASE_DIR=/path/with/firebase-and-firebase-tools node tests/e2e.mjs
```
Where the Firebase emulators cannot be downloaded, add `STANDIN=1` to use the in-memory stand-in in `tests/standin.mjs`.

Fonts: Playfair and Figtree, both under the SIL Open Font License 1.1, trimmed to the letters the app uses.
