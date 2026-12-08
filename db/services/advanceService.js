const AdvanceBooking = require('../models/AdvanceBooking');
const { getNextInvoiceNumber, peekNextInvoiceNumber } = require('../models/Counter');
const { round2 } = require('./calc');
const customerService = require('./customerService');
const ledgerService = require('./ledgerService');

async function safeUpsertCustomer(data) {
  try {
    await customerService.upsertFromBill({ custMobile: data.custMobile, custName: data.custName, custAddress: data.custAddress });
  } catch (e) {
    console.error('[advanceService] customer upsert failed', e);
  }
}

async function safeRecordLedger(entry) {
  try {
    await ledgerService.recordEntry(entry);
  } catch (e) {
    console.error('[advanceService] ledger entry failed', e);
  }
}

async function peekNextInvoice() {
  return peekNextInvoiceNumber('advance');
}

async function save(payload) {
  const isNew = !payload._id;
  const data = {
    date: payload.date,
    custName: (payload.custName || '').trim(),
    custMobile: payload.custMobile || '',
    custAddress: (payload.custAddress || '').trim(),
    itemDesc: (payload.itemDesc || '').trim(),
    note: payload.note || '',
    payments: payload.payments || []
  };
  if (isNew) {
    data.invoiceNo = await getNextInvoiceNumber('advance');
    const doc = new AdvanceBooking(data);
    await doc.save();
    await safeUpsertCustomer(data);
    if (data.custMobile) {
      for (const p of data.payments) {
        await safeRecordLedger({
          customerMobile: data.custMobile,
          date: p.date,
          type: 'advance_credit_received',
          cashDelta: -p.amount,
          relatedRecordType: 'advance',
          relatedRecordId: doc._id,
          relatedInvoiceNo: data.invoiceNo,
          note: 'Advance booking payment'
        });
      }
    }
    return doc.toObject();
  }
  const existing = await AdvanceBooking.findById(payload._id);
  if (!existing) throw new Error('NOT_FOUND');
  data.invoiceNo = existing.invoiceNo;
  data.revision = existing.everPrinted ? existing.revision + 1 : existing.revision;
  data.everPrinted = existing.everPrinted;
  Object.assign(existing, data);
  await existing.save();
  await safeUpsertCustomer(data);
  return existing.toObject();
}

async function markPrinted(id) {
  const doc = await AdvanceBooking.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.everPrinted = true;
  await doc.save();
  return doc.toObject();
}

/** "Mark Completed — No Payment Due" (Part D) — a plain closure flag here:
 *  an Advance Booking receipt only ever records money already received
 *  (no partial-due concept), so there's nothing to waive in the ledger. */
async function markNoPaymentRequired(id) {
  const doc = await AdvanceBooking.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.noPaymentRequired = true;
  await doc.save();
  return doc.toObject();
}

async function getById(id) {
  const doc = await AdvanceBooking.findById(id);
  return doc ? doc.toObject() : null;
}

async function list(filters = {}) {
  const q = {};
  if (filters.invoiceNo) q.invoiceNo = { $regex: filters.invoiceNo, $options: 'i' };
  if (filters.custName) q.custName = { $regex: filters.custName, $options: 'i' };
  if (filters.date) q.date = filters.date;
  return AdvanceBooking.find(q).sort({ createdAt: -1 }).lean();
}

async function deleteOne(id) {
  await AdvanceBooking.findByIdAndDelete(id);
  try {
    await ledgerService.reverseEntriesFor('advance', id, 'Advance booking deleted');
  } catch (e) {
    console.error('[advanceService] ledger reversal on delete failed', e);
  }
}

module.exports = { peekNextInvoice, save, markPrinted, markNoPaymentRequired, getById, list, deleteOne };
