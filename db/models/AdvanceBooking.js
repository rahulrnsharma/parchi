const mongoose = require('mongoose');
const { Schema } = mongoose;

const AdvPaymentSchema = new Schema(
  { date: { type: String, required: true }, amount: { type: Number, required: true, min: 0.01 } },
  { _id: false }
);

const AdvanceBookingSchema = new Schema(
  {
    recordType: { type: String, default: 'advance', immutable: true },
    invoiceNo: { type: String, required: true, unique: true, index: true },
    date: { type: String, required: true },
    custName: { type: String, default: '', trim: true },
    custMobile: { type: String, default: '' },
    custAddress: { type: String, default: '', trim: true },
    itemDesc: { type: String, default: '', trim: true },
    note: { type: String, default: '' },
    payments: { type: [AdvPaymentSchema], default: [] },
    noPaymentRequired: { type: Boolean, default: false },
    revision: { type: Number, default: 1 },
    everPrinted: { type: Boolean, default: false }
  },
  { timestamps: true }
);

AdvanceBookingSchema.pre('validate', function (next) {
  if (!this.itemDesc || !this.itemDesc.trim()) {
    return next(new Error('EMPTY_BILL: Item / Booking का विवरण ज़रूरी है — खाली receipt save नहीं हो सकती.'));
  }
  next();
});

AdvanceBookingSchema.index({ custName: 1 });
AdvanceBookingSchema.index({ date: 1 });

module.exports = mongoose.model('AdvanceBooking', AdvanceBookingSchema);
