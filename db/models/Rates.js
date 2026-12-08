const mongoose = require('mongoose');
const { Schema } = mongoose;

const RatesSchema = new Schema(
  {
    _id: { type: String, default: 'rates_singleton' },
    gold: { type: Number, default: 0, min: 0 },
    silver: { type: Number, default: 0, min: 0 },
    updatedAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

module.exports = mongoose.model('Rates', RatesSchema);
