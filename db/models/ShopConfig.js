/**
 * ShopConfig — one document per installation (singleton pattern via fixed _id).
 * Holds everything specific to the shop using this software: identity, bank
 * details, UPI/QR, default preferences, and custom item-description suggestions.
 */
const mongoose = require('mongoose');
const { Schema } = mongoose;

const ShopConfigSchema = new Schema(
  {
    _id: { type: String, default: 'shop_config_singleton' },
    shopName: { type: String, required: true, default: 'Sanwariya Jewellers' },
    mobile: { type: String, default: '' },
    address: { type: String, default: '' },
    gstin: { type: String, default: '' },
    bankName: { type: String, default: '' },
    bankBranch: { type: String, default: '' },
    ifsc: { type: String, default: '' },
    accountNo: { type: String, default: '' },
    upiId: { type: String, default: '' },
    qrImageData: { type: String, default: '' }, // base64 data URI of uploaded QR, optional
    logoImageData: { type: String, default: '' }, // base64 data URI of uploaded shop logo, optional
    showMakingDefault: { type: Boolean, default: true },
    customSuggestions: { type: [String], default: [] },
    defaultPrintCopies: { type: Number, default: 2, min: 1, max: 2 },
    printPageSize: { type: String, enum: ['default', 'custom', 'a5'], default: 'default' },
    defaultTemplate: { type: String, enum: ['classic-7x8', 'compact-5x7'], default: 'classic-7x8' },
    language: { type: String, enum: ['hi', 'en'], default: 'hi' },
    // Minimum advance %, of the estimated value, required to book a
    // rate-locked custom order (requirement #3 — "at least ~50%, shop-
    // configurable"). Not enforced as a hard block (a shop may still choose
    // to book below it for a trusted customer) — shown as guidance on the
    // booking form and snapshotted onto each order at booking time for audit.
    minBookingAdvancePercent: { type: Number, default: 50, min: 0, max: 100 }
  },
  { timestamps: true, _id: false }
);

module.exports = mongoose.model('ShopConfig', ShopConfigSchema);
