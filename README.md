# mccord-money
Private household budgeting app. Static files on GitHub Pages, sign-in and one shared record through Firebase. No build step and no dependencies.

**This repository is public. Never commit household figures, names of accounts, backups or import files.** Tests use made-up data only.

| File | What it does |
|---|---|
| `engine.js` | The only place money and dates are calculated |
| `app.js`, `plan.js`, `ui.js` | Screens, forms, saving and syncing |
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
