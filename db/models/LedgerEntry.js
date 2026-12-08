/**
 * LedgerEntry — the single, append-only source of truth for a customer's
 * running cash-due and gold-advance (fine grams) balances. Never updated or
 * deleted once written; a correction is a new `reversal` entry pointing back
 * at what it corrects, so the full history stays permanently auditable (see
 * ledgerService.js for the read/write API — this file is schema only).
 *
 * Cash and gold are tracked as two completely separate delta fields and are
 * never combined into one figure, by design (a customer's cash due and their
 * gold-advance credit are different things and must never be netted against
 * each other silently).
 *
 * Sign convention for both delta fields: positive increases what the
 * customer owes / is credited going forward from the shop's perspective for
 * that resource (cash: shop is owed more; gold: customer has more fine-gold
 * credit); negative decreases it (a payment received; gold credit netted
 * against a finished piece).
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const LEDGER_TYPES = [
  'sale_created', // a new sale bill's grandTotal — cash owed increases
  'payment_received', // cash payment against any due bill — cash owed decreases
  'advance_credit_received', // cash paid into an Advance Booking receipt — cash owed decreases
  'order_value_booked', // an order's estimated value fixed at booking time — cash owed increases
  'order_advance', // cash payment against an order (at booking or completion) — cash owed decreases
  'order_finalized', // final value vs. estimated value correction at order completion — cash owed adjusts by the difference
  'gold_advance_deposit', // customer deposits old gold as an advance — gold credit increases
  'gold_advance_netted', // gold credit applied against a finished piece (and its cash-equivalent value credited) — gold credit AND cash owed both decrease
  'opening_balance', // legacy/paper-era onboarding starting balance (cash and/or gold)
  'waived', // "Mark Completed — No Payment Due" override — cash owed decreases to zero
  'reversal' // corrects an earlier entry (e.g. a deleted bill or removed payment)
];

const LegacyRefSchema = new Schema(
  {
    invoiceNo: { type: String, default: '' },
    date: { type: String, default: '' },
    amount: { type: Number, default: 0 },
    note: { type: String, default: '' }
  },
  { _id: false }
);

const LedgerEntrySchema = new Schema(
  {
    customerMobile: { type: String, required: true, index: true },
    date: { type: String, required: true }, // YYYY-MM-DD, the transaction date (not necessarily today)
    type: { type: String, enum: LEDGER_TYPES, required: true },
    cashDelta: { type: Number, default: 0 },
    goldFineDelta: { type: Number, default: 0 }, // fine grams
    relatedRecordType: { type: String, enum: ['sale', 'advance', 'order', 'oldsale', 'jobcard', 'opening', 'none'], default: 'none' },
    relatedRecordId: { type: Schema.Types.ObjectId, default: null },
    relatedInvoiceNo: { type: String, default: '' },
    note: { type: String, default: '' },
    legacyRefs: { type: [LegacyRefSchema], default: undefined } // only populated on 'opening_balance' entries
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

LedgerEntrySchema.index({ customerMobile: 1, date: 1, createdAt: 1 });
LedgerEntrySchema.index({ relatedRecordType: 1, relatedRecordId: 1 });

const LedgerEntry = mongoose.model('LedgerEntry', LedgerEntrySchema);
LedgerEntry.TYPES = LEDGER_TYPES;

module.exports = LedgerEntry;
