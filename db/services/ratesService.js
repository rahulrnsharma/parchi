const Rates = require('../models/Rates');

async function getRates() {
  let doc = await Rates.findById('rates_singleton');
  if (!doc) {
    doc = new Rates({ gold: 0, silver: 0 });
    await doc.save();
  }
  return doc.toObject();
}

async function setRates(gold, silver) {
  const doc = await Rates.findByIdAndUpdate(
    'rates_singleton',
    { gold: Number(gold) || 0, silver: Number(silver) || 0, updatedAt: new Date() },
    { new: true, upsert: true }
  );
  return doc.toObject();
}

module.exports = { getRates, setRates };
