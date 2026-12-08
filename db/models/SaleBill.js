/**
 * SaleBill — covers both Estimation and GST bills (distinguished by `mode`).
 * Contains item rows, an optional "old exchange" (old gold/silver taken in),
 * and an embedded payment history for due/partial/paid/advance tracking.
 *
 * Business rule enforced at schema level: a bill MUST have at least one row
 * with either a description or a non-zero amount — an empty bill cannot be
 * saved (see the pre-validate hook below).
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const RowSchema = new Schema(
  {
    desc: { type: String, default: '', trim: true },
    hsn: { type: String, default: '' },
    netWt: { type: Number, default: 0, min: 0 },
    material: { type: String, enum: ['gold', 'silver', 'other', 'service'], default: 'gold' },
    rate: { type: Number, default: 0, min: 0 },
    makingType: { type: String, enum: ['percent', 'pergram', 'lumpsum'], default: 'percent' },
    makingValue: { type: Number, default: 0 },
    makingAmount: { type: Number, default: 0 },
    otherChargeLabel: { type: String, default: '', trim: true }, // e.g. "Hallmark"
    otherChargeAmount: { type: Number, default: 0 },
    amount: { type: Number, default: 0 },
    locked: { type: Boolean, default: false } // true if amount was manually overridden (double-click edit)
  },
  { _id: false }
);

const OldExchangeRowSchema = new Schema(
  {
    desc: { type: String, default: '', trim: true },
    weight: { type: Number, default: 0, min: 0 },
    amount: { type: Number, default: 0, min: 0 }
  },
  { _id: false }
);

const PaymentSchema = new Schema(
  {
    date: { type: String, required: true }, // stored as YYYY-MM-DD for simple display/printing
    amount: { type: Number, required: true, min: 0.01 },
    mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
    createdAt: { type: Date, default: Date.now },
    printedInFull: { type: Boolean, default: false },
    printedSingleAt: { type: Date, default: null }
  },
  { timestamps: false }
);

const SaleBillSchema = new Schema(
  {
    recordType: { type: String, default: 'sale', immutable: true },
    mode: { type: String, enum: ['estimation', 'gst'], required: true },
    invoiceNo: { type: String, required: true, unique: true, index: true },
    date: { type: String, required: true },

    custName: { type: String, default: '', trim: true },
    custMobile: { type: String, default: '' },
    custAddress: { type: String, default: '', trim: true },
    buyerGstin: { type: String, default: '' },
    buyerPan: { type: String, default: '' },

    showMaking: { type: Boolean, default: true },
    rows: { type: [RowSchema], default: [] },
    oldExchange: { type: [OldExchangeRowSchema], default: [] },

    cgstPct: { type: Number, default: 1.5 },
    sgstPct: { type: Number, default: 1.5 },
    subtotal: { type: Number, default: 0 },
    exchangeTotal: { type: Number, default: 0 },
    discountType: { type: String, enum: ['flat', 'percent'], default: 'flat' },
    discountValue: { type: Number, default: 0 },
    discountAmount: { type: Number, default: 0 },
    cgstAmt: { type: Number, default: 0 },
    sgstAmt: { type: Number, default: 0 },
    roundOff: { type: Number, default: 0 },
    grandTotal: { type: Number, required: true },
    grandTotalLocked: { type: Boolean, default: false },

    isDue: { type: Boolean, default: false },
    payments: { type: [PaymentSchema], default: [] },
    printedPaymentCount: { type: Number, default: 0 },
    expectedPaymentDate: { type: String, default: '' }, // YYYY-MM-DD, optional
    expectedPaymentNote: { type: String, default: '' },
    noPaymentRequired: { type: Boolean, default: false },

    revision: { type: Number, default: 1 },
    everPrinted: { type: Boolean, default: false },

    // Where PDFs for this bill were written on disk, for the PDF Bills browser.
    pdfPaths: { type: [String], default: [] }
  },
  { timestamps: true }
);

// --- Business rule: an empty bill (no real line items) must never be saved. ---
SaleBillSchema.pre('validate', function (next) {
  const hasRealRow = (this.rows || []).some(
    (r) => (r.desc && r.desc.trim().length > 0) || Math.abs(r.amount || 0) > 0
  );
  if (!hasRealRow) {
    return next(new Error('EMPTY_BILL: कृपया कम से कम एक item जोड़ें — खाली bill save नहीं हो सकता.'));
  }
  next();
});

// --- Derived helper (not persisted): current payment status for this bill. ---
SaleBillSchema.methods.computeStatus = function () {
  const totalPaid = (this.payments || []).reduce((s, p) => s + p.amount, 0);
  if (this.grandTotal < 0) {
    const owed = Math.abs(this.grandTotal);
    const remaining = owed - totalPaid;
    return { kind: remaining <= 0 ? 'advance_settled' : 'advance', remaining, owed };
  }
  const remaining = this.grandTotal - totalPaid;
  if (remaining <= 0) return { kind: 'paid', remaining: 0 };
  if (totalPaid > 0) return { kind: 'partial', remaining };
  return { kind: 'due', remaining };
};

SaleBillSchema.index({ custName: 1 });
SaleBillSchema.index({ date: 1 });
SaleBillSchema.index({ mode: 1 });

module.exports = mongoose.model('SaleBill', SaleBillSchema);
