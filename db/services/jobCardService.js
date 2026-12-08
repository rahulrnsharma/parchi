const JobCard = require('../models/JobCard');
const { getNextInvoiceNumber, peekNextInvoiceNumber } = require('../models/Counter');
const customerService = require('./customerService');

async function safeUpsertCustomer(data) {
  try {
    await customerService.upsertFromBill({ custMobile: data.custMobile, custName: data.custName });
  } catch (e) {
    console.error('[jobCardService] customer upsert failed', e);
  }
}

async function peekNextInvoice() {
  return peekNextInvoiceNumber('jobcard');
}

async function save(payload) {
  const isNew = !payload._id;
  const data = {
    dateReceived: payload.dateReceived,
    dateExpected: payload.dateExpected || '',
    status: payload.status || 'pending',
    custName: (payload.custName || '').trim(),
    custMobile: payload.custMobile || '',
    itemDesc: (payload.itemDesc || '').trim(),
    charge: Number(payload.charge) || 0,
    note: payload.note || ''
  };
  if (isNew) {
    data.invoiceNo = await getNextInvoiceNumber('jobcard');
    const doc = new JobCard(data);
    await doc.save();
    await safeUpsertCustomer(data);
    return doc.toObject();
  }
  const existing = await JobCard.findById(payload._id);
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
  const doc = await JobCard.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.everPrinted = true;
  await doc.save();
  return doc.toObject();
}

async function updateStatus(id, status) {
  const doc = await JobCard.findByIdAndUpdate(id, { status }, { new: true });
  return doc ? doc.toObject() : null;
}

/** "Mark Completed — No Payment Due" (Part D) — closes the job out
 *  (delivered, no charge collected). No ledger effect: Job Cards were
 *  never wired into the cash ledger (their `charge` field isn't
 *  due-tracked elsewhere either), so this is purely a status/closure flag. */
async function markNoPaymentRequired(id) {
  const doc = await JobCard.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.noPaymentRequired = true;
  doc.status = 'delivered';
  await doc.save();
  return doc.toObject();
}

async function getById(id) {
  const doc = await JobCard.findById(id);
  return doc ? doc.toObject() : null;
}

async function list(filters = {}) {
  const q = {};
  if (filters.invoiceNo) q.invoiceNo = { $regex: filters.invoiceNo, $options: 'i' };
  if (filters.custName) q.custName = { $regex: filters.custName, $options: 'i' };
  if (filters.status) q.status = filters.status;
  return JobCard.find(q).sort({ createdAt: -1 }).lean();
}

async function deleteOne(id) {
  await JobCard.findByIdAndDelete(id);
}

module.exports = { peekNextInvoice, save, markPrinted, updateStatus, markNoPaymentRequired, getById, list, deleteOne };
