/**
 * orderService.js — the custom order lifecycle (requirements #2-#4):
 * estimation (no payment, non-binding) → booked (rate-locked or open-rate,
 * a cash and/or old-gold advance) → completed (final weight/making/rate,
 * becomes the final bill). All three stages live on the SAME OrderReceipt
 * document/invoice number — see db/models/OrderReceipt.js's `stage` field.
 * Every function here is one stage transition (or an in-stage update); none
 * of them ever create a second document for the same order.
 */
const OrderReceipt = require('../models/OrderReceipt');
const { getNextInvoiceNumber, peekNextInvoiceNumber } = require('../models/Counter');
const { round2 } = require('./calc');
const customerService = require('./customerService');
const ledgerService = require('./ledgerService');
const shopConfigService = require('./shopConfigService');

async function safeUpsertCustomer(data) {
  try {
    await customerService.upsertFromBill({ custMobile: data.custMobile, custName: data.custName, custAddress: data.custAddress });
  } catch (e) {
    console.error('[orderService] customer upsert failed', e);
  }
}
async function safeRecordLedger(entry) {
  try {
    await ledgerService.recordEntry(entry);
  } catch (e) {
    console.error('[orderService] ledger entry failed', e);
  }
}

async function peekNextInvoice() {
  return peekNextInvoiceNumber('order');
}

/** Creates a new order at the estimation stage, or updates one still in
 *  that stage (no payment/due exists yet — requirement #2). */
async function saveEstimation(payload) {
  const estimatedValue = round2((Number(payload.estWeight) || 0) * 0 + (Number(payload.estMakingCharge) || 0)); // weight alone has no rate yet at pure-estimation; making charge is the only firm number until booking
  const data = {
    date: payload.date,
    custName: (payload.custName || '').trim(),
    custMobile: payload.custMobile || '',
    custAddress: (payload.custAddress || '').trim(),
    orderDesc: (payload.orderDesc || '').trim(),
    estWeight: Number(payload.estWeight) || 0,
    estMakingCharge: Number(payload.estMakingCharge) || 0,
    estimatedValue: Number(payload.estimatedValue) || estimatedValue,
    expectedDate: payload.expectedDate || '',
    estNote: payload.estNote || ''
  };

  const isNew = !payload._id;
  if (isNew) {
    data.invoiceNo = await getNextInvoiceNumber('order');
    data.stage = 'estimation';
    const doc = new OrderReceipt(data);
    await doc.save();
    await safeUpsertCustomer(data);
    return doc.toObject();
  }

  const existing = await OrderReceipt.findById(payload._id);
  if (!existing) throw new Error('NOT_FOUND');
  if (existing.stage !== 'estimation') throw new Error('INVALID_STAGE: यह order estimation stage में नहीं है।');
  data.invoiceNo = existing.invoiceNo;
  data.revision = existing.everPrinted ? existing.revision + 1 : existing.revision;
  data.everPrinted = existing.everPrinted;
  Object.assign(existing, data);
  await existing.save();
  await safeUpsertCustomer(data);
  return existing.toObject();
}

/**
 * Estimation → Booked. Fixes the order's estimated value as the customer's
 * real due (ledger `order_value_booked`), records the initial cash advance
 * and/or old-gold deposit (requirement #5) against it. `bookingType`
 * decides whether today's rate is locked in (`lockedRate`) or the
 * delivery-day rate applies later (`open_rate`).
 */
async function bookOrder(id, { bookingType, lockedRate, bookingDate, estimatedValue, initialPayment, metalAdvances }) {
  const doc = await OrderReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  if (doc.stage !== 'estimation') throw new Error('INVALID_STAGE: यह order पहले से booked/completed है।');

  const shopConfig = await shopConfigService.getConfig();

  doc.stage = 'booked';
  doc.bookingType = bookingType;
  doc.lockedRate = bookingType === 'rate_locked' ? round2(Number(lockedRate) || 0) : 0;
  doc.bookingDate = bookingDate;
  doc.minAdvancePercent = shopConfig.minBookingAdvancePercent || 50;
  if (estimatedValue) doc.estimatedValue = round2(Number(estimatedValue));

  const payments = [];
  if (initialPayment && Number(initialPayment.amount) > 0) {
    const p = { date: initialPayment.date, amount: round2(initialPayment.amount) };
    if (initialPayment.mode) p.mode = initialPayment.mode;
    payments.push(p);
  }
  doc.payments = payments;

  const metals = (metalAdvances || []).filter((m) => Number(m.grossWeight) > 0).map((m) => ({
    date: m.date,
    grossWeight: Number(m.grossWeight),
    purityPercent: Number(m.purityPercent),
    fineWeight: round2((Number(m.grossWeight) || 0) * (Number(m.purityPercent) || 0) / 100),
    note: m.note || ''
  }));
  doc.metalAdvances = metals;

  await doc.save();
  await safeUpsertCustomer(doc);

  if (doc.custMobile) {
    await safeRecordLedger({
      customerMobile: doc.custMobile, date: doc.bookingDate, type: 'order_value_booked',
      cashDelta: doc.estimatedValue, relatedRecordType: 'order', relatedRecordId: doc._id,
      relatedInvoiceNo: doc.invoiceNo, note: `Order booked (${bookingType === 'rate_locked' ? 'rate locked' : 'open rate'})`
    });
    for (const p of payments) {
      await safeRecordLedger({
        customerMobile: doc.custMobile, date: p.date, type: 'order_advance',
        cashDelta: -p.amount, relatedRecordType: 'order', relatedRecordId: doc._id,
        relatedInvoiceNo: doc.invoiceNo, note: p.mode ? `Booking advance (${p.mode})` : 'Booking advance'
      });
    }
    for (const m of metals) {
      await safeRecordLedger({
        customerMobile: doc.custMobile, date: m.date, type: 'gold_advance_deposit',
        goldFineDelta: m.fineWeight, relatedRecordType: 'order', relatedRecordId: doc._id,
        relatedInvoiceNo: doc.invoiceNo, note: `Gold advance: ${m.grossWeight}g @ ${m.purityPercent}% purity`
      });
    }
  }

  return doc.toObject();
}

/** Extra cash payment against a booked (or completed but still due) order. */
async function addOrderPayment(id, { date, amount, mode }) {
  const doc = await OrderReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  if (doc.stage === 'estimation') throw new Error('INVALID_STAGE: Estimation stage में payment नहीं ली जा सकती।');
  const payment = { date, amount: round2(amount) };
  if (mode) payment.mode = mode;
  doc.payments.push(payment);
  await doc.save();
  if (doc.custMobile) {
    await safeRecordLedger({
      customerMobile: doc.custMobile, date, type: 'order_advance', cashDelta: -payment.amount,
      relatedRecordType: 'order', relatedRecordId: doc._id, relatedInvoiceNo: doc.invoiceNo,
      note: mode ? `Order payment (${mode})` : 'Order payment'
    });
  }
  return doc.toObject();
}

/** An additional old-gold deposit against a booked order (can happen more
 *  than once before completion). */
async function addMetalAdvance(id, { date, grossWeight, purityPercent, note }) {
  const doc = await OrderReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  if (doc.stage === 'estimation') throw new Error('INVALID_STAGE: Estimation stage में gold advance नहीं ली जा सकती।');
  const fineWeight = round2((Number(grossWeight) || 0) * (Number(purityPercent) || 0) / 100);
  doc.metalAdvances.push({ date, grossWeight: Number(grossWeight), purityPercent: Number(purityPercent), fineWeight, note: note || '' });
  await doc.save();
  if (doc.custMobile) {
    await safeRecordLedger({
      customerMobile: doc.custMobile, date, type: 'gold_advance_deposit', goldFineDelta: fineWeight,
      relatedRecordType: 'order', relatedRecordId: doc._id, relatedInvoiceNo: doc.invoiceNo,
      note: `Gold advance: ${grossWeight}g @ ${purityPercent}% purity`
    });
  }
  return doc.toObject();
}

/**
 * Booked → Completed (requirement #4). Fixes final weight/making/rate
 * (open-rate orders use the day's current rate unless overridden), nets up
 * to `goldGramsApplied` fine grams of the customer's gold credit against
 * the piece's cash value (the physical "purity-matched metal drawn from
 * shop stock" the doc describes — this system tracks the customer-credit
 * side of that only, per your Part-C scope answer), and records the value
 * correction + netting as ledger entries. Balance is whatever's left,
 * computed the exact same way SaleBill.computeStatus() does.
 */
async function completeOrder(id, { finalWeight, finalMakingCharge, finalRate, deliveryDate, goldGramsApplied }) {
  const doc = await OrderReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  if (doc.stage !== 'booked') throw new Error('INVALID_STAGE: Order पहले booked होना चाहिए।');

  const rate = doc.bookingType === 'rate_locked' ? doc.lockedRate : round2(Number(finalRate) || 0);
  const finalTotalValue = round2((Number(finalWeight) || 0) * rate + (Number(finalMakingCharge) || 0));

  doc.stage = 'completed';
  doc.finalWeight = Number(finalWeight) || 0;
  doc.finalMakingCharge = Number(finalMakingCharge) || 0;
  doc.finalRate = rate;
  doc.finalTotalValue = finalTotalValue;
  doc.deliveryDate = deliveryDate;
  await doc.save();

  if (doc.custMobile) {
    const valueDelta = round2(finalTotalValue - doc.estimatedValue);
    if (valueDelta) {
      await safeRecordLedger({
        customerMobile: doc.custMobile, date: deliveryDate, type: 'order_finalized', cashDelta: valueDelta,
        relatedRecordType: 'order', relatedRecordId: doc._id, relatedInvoiceNo: doc.invoiceNo,
        note: 'Final value vs. estimate correction'
      });
    }
    const goldApplied = round2(Number(goldGramsApplied) || 0);
    if (goldApplied > 0) {
      const goldValueApplied = round2(goldApplied * rate);
      await safeRecordLedger({
        customerMobile: doc.custMobile, date: deliveryDate, type: 'gold_advance_netted',
        cashDelta: -goldValueApplied, goldFineDelta: -goldApplied,
        relatedRecordType: 'order', relatedRecordId: doc._id, relatedInvoiceNo: doc.invoiceNo,
        note: `${goldApplied}g gold credit applied @ ${rate}/g`
      });
    }
  }

  return doc.toObject();
}

/** "Mark Completed — No Payment Due" (Part D) — closes out the order
 *  regardless of stage without requiring the balance to actually be paid;
 *  writes a `waived` ledger entry zeroing whatever's currently due. */
async function markCompletedNoPayment(id) {
  const doc = await OrderReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.noPaymentRequired = true;
  if (doc.stage !== 'completed') doc.stage = 'completed';
  await doc.save();
  if (doc.custMobile) {
    const { cashDue } = await ledgerService.getBalanceForRecord('order', doc._id);
    if (cashDue > 0) {
      await safeRecordLedger({
        customerMobile: doc.custMobile, date: new Date().toISOString().slice(0, 10), type: 'waived',
        cashDelta: -cashDue, relatedRecordType: 'order', relatedRecordId: doc._id,
        relatedInvoiceNo: doc.invoiceNo, note: 'Marked completed — no payment required'
      });
    }
  }
  return doc.toObject();
}

async function getById(id) {
  const doc = await OrderReceipt.findById(id);
  return doc ? doc.toObject() : null;
}

async function list(filters = {}) {
  const q = {};
  if (filters.invoiceNo) q.invoiceNo = { $regex: filters.invoiceNo, $options: 'i' };
  if (filters.custName) q.custName = { $regex: filters.custName, $options: 'i' };
  if (filters.date) q.date = filters.date;
  return OrderReceipt.find(q).sort({ createdAt: -1 }).lean();
}

async function deleteOne(id) {
  await OrderReceipt.findByIdAndDelete(id);
  try {
    await ledgerService.reverseEntriesFor('order', id, 'Order deleted');
  } catch (e) {
    console.error('[orderService] ledger reversal on delete failed', e);
  }
}

async function markPrinted(id) {
  const doc = await OrderReceipt.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.everPrinted = true;
  await doc.save();
  return doc.toObject();
}

module.exports = {
  peekNextInvoice,
  saveEstimation,
  bookOrder,
  addOrderPayment,
  addMetalAdvance,
  completeOrder,
  markCompletedNoPayment,
  markPrinted,
  getById,
  list,
  deleteOne
};
