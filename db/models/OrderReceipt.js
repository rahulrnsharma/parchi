/**
 * OrderReceipt — a custom order that lives as ONE document across its whole
 * lifecycle (requirement #2-#4): estimation (non-binding, no payment) →
 * booked (rate-locked or open-rate, an advance paid — possibly partly in
 * old gold) → completed (final weight/making/rate fixed, becomes the final
 * bill). `stage` gates which of the fields below are meaningful; the
 * invoice number is issued once at creation and never changes, so the same
 * slip/number carries all the way through to delivery.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const PaymentSchema = new Schema(
  {
    date: { type: String, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    mode: { type: String, enum: ['cash', 'upi', 'bank'], default: 'cash' },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: true }
);

const MetalAdvanceSchema = new Schema(
  {
    date: { type: String, required: true },
    grossWeight: { type: Number, required: true, min: 0 },
    purityPercent: { type: Number, required: true, min: 0, max: 100 },
    fineWeight: { type: Number, required: true, min: 0 }, // grossWeight * purityPercent/100, computed server-side
    note: { type: String, default: '' }
  },
  { _id: true }
);

const OrderReceiptSchema = new Schema(
  {
    recordType: { type: String, default: 'order', immutable: true },
    invoiceNo: { type: String, required: true, unique: true, index: true },
    date: { type: String, required: true }, // date the order record was first created (estimation date)
    custName: { type: String, default: '', trim: true },
    custMobile: { type: String, default: '' },
    custAddress: { type: String, default: '', trim: true },

    stage: { type: String, enum: ['estimation', 'booked', 'completed'], default: 'estimation' },

    orderDesc: { type: String, default: '', trim: true },

    // --- Estimation stage (requirement #2 — non-binding, no payment) ---
    estWeight: { type: Number, default: 0, min: 0 },
    estMakingCharge: { type: Number, default: 0, min: 0 },
    estimatedValue: { type: Number, default: 0, min: 0 },
    expectedDate: { type: String, default: '' },
    estNote: { type: String, default: '' },

    // --- Booking stage (requirement #3) ---
    bookingType: { type: String, enum: ['', 'rate_locked', 'open_rate'], default: '' },
    lockedRate: { type: Number, default: 0, min: 0 }, // only meaningful when bookingType === 'rate_locked'
    bookingDate: { type: String, default: '' },
    minAdvancePercent: { type: Number, default: 0 }, // snapshot of ShopConfig.minBookingAdvancePercent at booking time, for audit
    payments: { type: [PaymentSchema], default: [] },
    metalAdvances: { type: [MetalAdvanceSchema], default: [] },

    // --- Completion stage (requirement #4) ---
    finalWeight: { type: Number, default: 0, min: 0 },
    finalMakingCharge: { type: Number, default: 0, min: 0 },
    finalRate: { type: Number, default: 0, min: 0 },
    finalTotalValue: { type: Number, default: 0, min: 0 },
    deliveryDate: { type: String, default: '' },

    noPaymentRequired: { type: Boolean, default: false },

    signedAck: { type: Boolean, default: false },
    revision: { type: Number, default: 1 },
    everPrinted: { type: Boolean, default: false }
  },
  { timestamps: true }
);

OrderReceiptSchema.pre('validate', function (next) {
  if (!this.orderDesc || !this.orderDesc.trim()) {
    return next(new Error('EMPTY_BILL: Order Description ज़रूरी है — खाली receipt save नहीं हो सकती.'));
  }
  next();
});

OrderReceiptSchema.index({ custName: 1 });
OrderReceiptSchema.index({ date: 1 });
OrderReceiptSchema.index({ stage: 1 });

module.exports = mongoose.model('OrderReceipt', OrderReceiptSchema);
