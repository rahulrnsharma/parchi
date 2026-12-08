const mongoose = require('mongoose');
const { Schema } = mongoose;

const OldSaleItemSchema = new Schema(
  {
    desc: { type: String, default: '', trim: true },
    weight: { type: Number, default: 0, min: 0 },
    amount: { type: Number, default: 0, min: 0 }
  },
  { _id: false }
);

const OldSaleReceiptSchema = new Schema(
  {
    recordType: { type: String, default: 'oldsale', immutable: true },
    invoiceNo: { type: String, required: true, unique: true, index: true },
    date: { type: String, required: true },
    custName: { type: String, default: '', trim: true },
    custMobile: { type: String, default: '' },
    custAddress: { type: String, default: '', trim: true },
    idProof: { type: String, default: '' },
    items: { type: [OldSaleItemSchema], default: [] },
    totalAmount: { type: Number, default: 0 },
    declarationText: { type: String, default: '' },
    signedAck: { type: Boolean, default: false },
    noPaymentRequired: { type: Boolean, default: false },
    revision: { type: Number, default: 1 },
    everPrinted: { type: Boolean, default: false }
  },
  { timestamps: true }
);

OldSaleReceiptSchema.pre('validate', function (next) {
  const hasRealItem = (this.items || []).some(
    (it) => (it.desc && it.desc.trim().length > 0) || (it.amount || 0) > 0
  );
  if (!hasRealItem) {
    return next(new Error('EMPTY_BILL: कम से कम एक item ज़रूरी है — खाली receipt save नहीं हो सकती.'));
  }
  next();
});

OldSaleReceiptSchema.index({ custName: 1 });
OldSaleReceiptSchema.index({ date: 1 });

module.exports = mongoose.model('OldSaleReceipt', OldSaleReceiptSchema);
