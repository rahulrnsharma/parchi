const mongoose = require('mongoose');
const { Schema } = mongoose;

const JobCardSchema = new Schema(
  {
    recordType: { type: String, default: 'jobcard', immutable: true },
    invoiceNo: { type: String, required: true, unique: true, index: true },
    dateReceived: { type: String, required: true },
    dateExpected: { type: String, default: '' },
    status: { type: String, enum: ['pending', 'ready', 'delivered'], default: 'pending' },
    custName: { type: String, default: '', trim: true },
    custMobile: { type: String, default: '' },
    itemDesc: { type: String, default: '', trim: true },
    charge: { type: Number, default: 0, min: 0 },
    note: { type: String, default: '' },
    noPaymentRequired: { type: Boolean, default: false },
    revision: { type: Number, default: 1 },
    everPrinted: { type: Boolean, default: false }
  },
  { timestamps: true }
);

JobCardSchema.pre('validate', function (next) {
  if (!this.itemDesc || !this.itemDesc.trim()) {
    return next(new Error('EMPTY_BILL: Item Description ज़रूरी है — खाली job card save नहीं हो सकता.'));
  }
  next();
});

JobCardSchema.index({ custName: 1 });
JobCardSchema.index({ status: 1 });

module.exports = mongoose.model('JobCard', JobCardSchema);
