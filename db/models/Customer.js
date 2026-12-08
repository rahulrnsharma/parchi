/**
 * Customer — auto-created the first time a bill (any of the 5 types) is
 * saved with a mobile number filled in (see customerService.upsertFromBill).
 * `mobile` is the identity key. name/address are editable here afterward
 * and are never silently overwritten by a later bill's values — see
 * customerService for that rule.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const CustomerSchema = new Schema(
  {
    mobile: { type: String, required: true, unique: true, index: true },
    name: { type: String, default: '', trim: true },
    address: { type: String, default: '', trim: true },
    altPhone: { type: String, default: '', trim: true },
    city: { type: String, default: '', trim: true },
    gstin: { type: String, default: '', trim: true },
    notes: { type: String, default: '', trim: true },
    // Another customer's `mobile` — who referred this customer. Plain string
    // reference (not a formal Mongoose ref), matching how the rest of this
    // app already treats mobile as the customer identity key.
    referredByMobile: { type: String, default: '', trim: true }
  },
  { timestamps: true }
);

module.exports = mongoose.model('Customer', CustomerSchema);
