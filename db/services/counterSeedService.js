/**
 * counterSeedService.js — one-time-per-series safety net for the invoice
 * Counter (db/models/Counter.js). Runs once on every app startup; for any
 * series that doesn't have a Counter document yet, seeds it from the
 * highest invoice number already saved for that series (or the schema's
 * own default starting point if none exist), so turning on strict
 * server-side invoice numbering can never silently restart a shop's
 * numbering from 1 after they already have real bills — which is exactly
 * what happened here: the numbering bug meant getNextInvoiceNumber() had
 * never once been called, so no Counter document existed at all despite
 * real sale bills already running past invoice 1000.
 *
 * Safe to call on every boot — the moment a series' Counter document
 * exists, this becomes a no-op for that series forever.
 */
const { Counter, PREFIXES } = require('../models/Counter');
const SaleBill = require('../models/SaleBill');
const AdvanceBooking = require('../models/AdvanceBooking');
const OrderReceipt = require('../models/OrderReceipt');
const OldSaleReceipt = require('../models/OldSaleReceipt');
const JobCard = require('../models/JobCard');

const SERIES = [
  { id: 'sale', Model: SaleBill },
  { id: 'advance', Model: AdvanceBooking },
  { id: 'order', Model: OrderReceipt },
  { id: 'oldsale', Model: OldSaleReceipt },
  { id: 'jobcard', Model: JobCard }
];

const DEFAULT_SEQ = 100; // matches Counter schema's default -> first issued number is 101

async function maxExistingInvoiceNumber(Model, prefix) {
  const docs = await Model.find({}, { invoiceNo: 1 }).lean();
  let max = 0;
  for (const doc of docs) {
    const raw = prefix ? String(doc.invoiceNo || '').slice(prefix.length) : String(doc.invoiceNo || '');
    const n = parseInt(raw, 10);
    if (!isNaN(n) && n > max) max = n;
  }
  return max;
}

async function ensureCounterSeeded() {
  for (const { id, Model } of SERIES) {
    const existing = await Counter.findById(id);
    if (existing) continue; // already seeded / in active use — never touch again

    const maxSeen = await maxExistingInvoiceNumber(Model, PREFIXES[id]);
    const seq = Math.max(DEFAULT_SEQ, maxSeen);
    await Counter.create({ _id: id, seq });
    console.log(`[counterSeed] seeded '${id}' counter at seq=${seq} (highest existing invoice: ${maxSeen || 'none'})`);
  }
}

module.exports = { ensureCounterSeeded };
