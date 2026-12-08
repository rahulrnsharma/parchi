const fs = require('fs');
const path = require('path');
const SaleBill = require('../models/SaleBill');
const AdvanceBooking = require('../models/AdvanceBooking');
const OrderReceipt = require('../models/OrderReceipt');
const OldSaleReceipt = require('../models/OldSaleReceipt');
const JobCard = require('../models/JobCard');
const { Counter } = require('../models/Counter');
const ShopConfig = require('../models/ShopConfig');
const Rates = require('../models/Rates');

async function exportBackup(filePath) {
  const [saleBills, advanceBookings, orderReceipts, oldSaleReceipts, jobCards, counters, shopConfig, rates] =
    await Promise.all([
      SaleBill.find().lean(),
      AdvanceBooking.find().lean(),
      OrderReceipt.find().lean(),
      OldSaleReceipt.find().lean(),
      JobCard.find().lean(),
      Counter.find().lean(),
      ShopConfig.find().lean(),
      Rates.find().lean()
    ]);

  const payload = {
    exportedAt: new Date().toISOString(),
    schemaVersion: 1,
    saleBills,
    advanceBookings,
    orderReceipts,
    oldSaleReceipts,
    jobCards,
    counters,
    shopConfig,
    rates
  };

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(payload, null, 2), 'utf8');
  return { ok: true, filePath, recordCount: saleBills.length + advanceBookings.length + orderReceipts.length + oldSaleReceipts.length + jobCards.length };
}

/**
 * Restores from a backup file. This is a destructive, full-replace restore
 * (matches the intent of the earlier browser version's "Restore" button) —
 * all current collections are cleared first, then the backup is loaded in.
 */
async function restoreBackup(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  const data = JSON.parse(raw);

  await Promise.all([
    SaleBill.deleteMany({}),
    AdvanceBooking.deleteMany({}),
    OrderReceipt.deleteMany({}),
    OldSaleReceipt.deleteMany({}),
    JobCard.deleteMany({}),
    Counter.deleteMany({}),
    ShopConfig.deleteMany({}),
    Rates.deleteMany({})
  ]);

  if (data.saleBills?.length) await SaleBill.insertMany(data.saleBills);
  if (data.advanceBookings?.length) await AdvanceBooking.insertMany(data.advanceBookings);
  if (data.orderReceipts?.length) await OrderReceipt.insertMany(data.orderReceipts);
  if (data.oldSaleReceipts?.length) await OldSaleReceipt.insertMany(data.oldSaleReceipts);
  if (data.jobCards?.length) await JobCard.insertMany(data.jobCards);
  if (data.counters?.length) await Counter.insertMany(data.counters);
  if (data.shopConfig?.length) await ShopConfig.insertMany(data.shopConfig);
  if (data.rates?.length) await Rates.insertMany(data.rates);

  return { ok: true, restoredAt: new Date().toISOString() };
}

module.exports = { exportBackup, restoreBackup };
