/**
 * db/backfillLedger.js
 * ---------------------------------------------------------------------------
 * One-time, additive backfill: creates LedgerEntry rows for every existing
 * SaleBill/AdvanceBooking document that predates the ledger (Part B of the
 * Order Lifecycle / Ledger feature) and doesn't have any ledger entries yet.
 * Needed because the Customer Detail page's "Current Due" and "Gold
 * Advance" tiles now read from the ledger (see customerService.js) — without
 * this, a shop's pre-existing bills would look paid off even though the
 * ledger simply never saw them.
 *
 * Purely additive (only ever inserts LedgerEntry documents, never touches
 * SaleBill/AdvanceBooking) and idempotent (skipped entirely once the
 * completion marker exists, and per-bill skipped if that bill already has
 * at least one ledger entry) — safe to run on every launch.
 * ---------------------------------------------------------------------------
 */
const path = require('path');
const fs = require('fs');
const { app } = require('electron');
const SaleBill = require('./models/SaleBill');
const AdvanceBooking = require('./models/AdvanceBooking');
const LedgerEntry = require('./models/LedgerEntry');

function markerPath() {
  return path.join(app.getPath('userData'), 'JewellersBillingData', '.ledger-backfilled');
}

async function backfillLedgerIfNeeded() {
  if (fs.existsSync(markerPath())) return { ran: false, reason: 'already-done' };

  let salesBackfilled = 0;
  let advancesBackfilled = 0;

  const sales = await SaleBill.find({ custMobile: { $ne: '' } }).lean();
  for (const b of sales) {
    const already = await LedgerEntry.exists({ relatedRecordType: 'sale', relatedRecordId: b._id });
    if (already) continue;
    await LedgerEntry.create({
      customerMobile: b.custMobile,
      date: b.date,
      type: 'sale_created',
      cashDelta: b.grandTotal,
      relatedRecordType: 'sale',
      relatedRecordId: b._id,
      relatedInvoiceNo: b.invoiceNo,
      note: 'Backfilled from existing bill'
    });
    for (const p of b.payments || []) {
      await LedgerEntry.create({
        customerMobile: b.custMobile,
        date: p.date,
        type: 'payment_received',
        cashDelta: -p.amount,
        relatedRecordType: 'sale',
        relatedRecordId: b._id,
        relatedInvoiceNo: b.invoiceNo,
        note: p.mode ? `Payment (${p.mode}) — backfilled` : 'Payment — backfilled'
      });
    }
    salesBackfilled++;
  }

  const advances = await AdvanceBooking.find({ custMobile: { $ne: '' } }).lean();
  for (const b of advances) {
    const already = await LedgerEntry.exists({ relatedRecordType: 'advance', relatedRecordId: b._id });
    if (already) continue;
    for (const p of b.payments || []) {
      await LedgerEntry.create({
        customerMobile: b.custMobile,
        date: p.date,
        type: 'advance_credit_received',
        cashDelta: -p.amount,
        relatedRecordType: 'advance',
        relatedRecordId: b._id,
        relatedInvoiceNo: b.invoiceNo,
        note: 'Backfilled from existing advance booking'
      });
    }
    advancesBackfilled++;
  }

  fs.writeFileSync(markerPath(), JSON.stringify({ backfilledAt: new Date().toISOString(), salesBackfilled, advancesBackfilled }, null, 2), 'utf8');
  console.log(`[ledgerBackfill] Backfilled ${salesBackfilled} sale bill(s), ${advancesBackfilled} advance booking(s).`);
  return { ran: true, salesBackfilled, advancesBackfilled };
}

module.exports = { backfillLedgerIfNeeded };
