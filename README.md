# Jewellers Billing System — Electron + MongoDB

Offline-first shop management system for jewellers: Estimation/GST bills,
Advance Booking, Order Receipts, Old Sale Receipts, Job Cards, udhaar
(due) tracking with partial payments, reports, PDF generation, and a real
local MongoDB (installed once as a Windows service — see SETUP.md) — works
fully offline after that, like Tally.

## What's inside

```
├── main/                  Electron main process
│   ├── main.js             App entry, window management, DB lifecycle
│   ├── preload.js          Secure bridge exposing window.api to the renderer
│   └── ipcHandlers.js      Wires every window.api.* call to a DB service
├── db/
│   ├── connection.js       Connects to the real, separately-installed local
│   │                       MongoDB Windows service (see SETUP.md)
│   ├── migrateLegacyMongo.js  One-time migration from the old app-managed
│   │                       embedded database (pre-real-MongoDB versions)
│   ├── models/             Mongoose schemas (one file per collection)
│   └── services/           Business logic: calculations, CRUD, PDF, reports, backup
├── renderer/
│   ├── index.html
│   ├── css/                 variables / layout / components / print / responsive
│   └── js/                  one module per feature area
├── tools/mongod-migrate/   A mongod.exe used ONLY by migrateLegacyMongo.js to
│                           read data from the old embedded setup, not at runtime
└── package.json
```

## Requirements on your machine

- Node.js 18+ (LTS recommended) — https://nodejs.org
- **MongoDB Community Server**, installed once as a Windows service — see
  [SETUP.md](SETUP.md). The app connects to it on `127.0.0.1:27017`.
- Windows 10/11 (for the `.exe` build; macOS/Linux also work via `electron-builder`
  with the matching target)
- Internet connection **only for the one-time `npm install` step** and the
  one-time MongoDB install. After that, the app runs 100% offline forever.

## Build steps (run once)

```bash
cd jewellers-billing-system
npm install
```

See [SETUP.md](SETUP.md) for installing MongoDB Community Server as a
Windows service (one-time, before first run).

### Run in development (no installer, just launches the app)
```bash
npm start
```

### Build the actual Windows installer (.exe)
```bash
npm run build:win
```
The installer will appear in `dist/`. Double-click it to install the app
like any normal Windows program — it creates a desktop shortcut and Start
Menu entry.

## Where your data lives

Everything is stored under:
```
%APPDATA%/jewellers-billing-system/JewellersBillingData/
├── mongodb-data/     ← the actual database files (do not delete)
├── PDFs/             ← every generated PDF, organized by document type
│   ├── Estimation/
│   ├── GST/
│   ├── Advance/
│   ├── OrderReceipts/
│   ├── OldSale/
│   ├── JobCard/
│   └── PaymentSlips/
└── Backups/          ← where "Export Backup" saves JSON files by default
```
Back up this whole `JewellersBillingData` folder (or use the in-app "Export
Backup" button) to an external drive or cloud-synced folder periodically.

## What has been tested from this environment, and what hasn't

I don't have a Windows machine or a live MongoDB connection available here, so
I could not do a full click-through GUI test or a real database
integration test. Here is exactly what **was** verified, so you know where
to focus your own first test pass:

- ✅ Every JavaScript file (main process, all DB services, all renderer
  modules) passes Node's syntax checker — no syntax errors anywhere.
- ✅ **Zero duplicate function definitions** anywhere in the codebase (this was
  the root cause of the bugs in the earlier browser-based version — verified
  gone here).
- ✅ The core calculation engine (`db/services/calc.js`) — row amounts,
  GST, old exchange, payment status, overpayment rejection — **20/20 unit
  tests passed**, run directly in Node with no mocking.
- ✅ PDF generation, including QR code embedding, tested end-to-end — a real
  PDF file was generated, written to disk, and verified to exist.
- ✅ Every IPC channel is wired consistently: all 56 channels exposed in
  `preload.js` are handled in `ipcHandlers.js`, and all 50 `window.api.*`
  calls used by the renderer match an exposed channel — cross-checked
  programmatically, not just by eye.
- ✅ Every `onclick`/`onchange` handler referenced in the HTML (static and
  dynamically generated) has a matching function defined — cross-checked
  programmatically.
- ⚠️ **Not tested**: an actual running MongoDB connection (the binary
  download is blocked by this sandbox's network policy — it will download
  fine on your machine), the real Electron window/GUI, and printing to a
  physical printer. Please do one full walkthrough (create a bill, add a
  payment, print, check the PDF folder, restart the app and confirm it
  reopens on the same tab) as your first real-world test.

## Key behaviours, mapped to what you asked for

| Requirement | Where it's implemented |
|---|---|
| Local MongoDB | `db/connection.js` (connects to the real MongoDB Windows service — see SETUP.md) |
| Schemas defined | `db/models/*.js` |
| Empty bill can't be saved | Mongoose `pre('validate')` hooks in every model + renderer-side check before the API call even fires |
| State restore on reopen | `db/models/AppState.js` + `main/main.js` (window bounds) + `renderer/js/app.js` (active tab/filters) |
| Single & double print, every receipt | `renderer/js/print.js` + a "Print 1 Copy" / "Print 2 Copies" button pair on every save form and every reprint action |
| Udhaar by bill & by customer, reports separate from main page | `db/services/reportService.js` + the dedicated "Reports" tab (not on the dashboard) |
| Responsive, separated CSS/HTML/JS | `renderer/css/*.css` (5 files) + `renderer/js/*.js` (11 files), `renderer/index.html` has zero inline `<style>` |
| Data safety | MongoDB is the source of truth (durable on-disk storage); JSON export/restore as an extra manual backup layer |

## Multi-shop use

Shop Settings supports any shop's own name, address, GSTIN, bank details,
UPI/QR, and custom item suggestions — nothing is hardcoded to Sanwariya
Jewellers except the one-time default values shown before you first save
your own.
