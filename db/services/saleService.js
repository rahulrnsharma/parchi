const SaleBill = require('../models/SaleBill');
const { getNextInvoiceNumber, peekNextInvoiceNumber } = require('../models/Counter');
const { computeSaleTotals, computeStatus, validatePaymentAmount, round2 } = require('./calc');
const customerService = require('./customerService');
const ledgerService = require('./ledgerService');

/** Never lets a customer-linking hiccup fail the bill save that triggered it. */
async function safeUpsertCustomer(data) {
  try {
    await customerService.upsertFromBill({ custMobile: data.custMobile, custName: data.custName, custAddress: data.custAddress });
  } catch (e) {
    console.error('[saleService] customer upsert failed', e);
  }
}

/** Never lets a ledger-write hiccup fail the bill/payment save that triggered it. */
async function safeRecordLedger(entry) {
  try {
    await ledgerService.recordEntry(entry);
  } catch (e) {
    console.error('[saleService] ledger entry failed', e);
  }
}

/** Returns what the next invoice number will be, for pre-filling a fresh form. */
async function peekNextInvoice() {
  return peekNextInvoiceNumber('sale');
}

/**
 * Creates or updates a sale bill. Totals are ALWAYS recomputed here from the
 * raw rows, never trusted blindly from the renderer — this is the server-side
 * guarantee that saved numbers are always internally consistent.
 * Throws if the bill has no real line items (enforced again at schema level too).
 */
async function saveSaleBill(payload) {
  const totals = computeSaleTotals(payload);
  const isNew = !payload._id;

  const data = {
    mode: payload.mode,
    date: payload.date,
    custName: (payload.custName || '').trim(),
    custMobile: payload.custMobile || '',
    custAddress: (payload.custAddress || '').trim(),
    buyerGstin: payload.buyerGstin || '',
    buyerPan: payload.buyerPan || '',
    showMaking: payload.showMaking !== false,
    rows: totals.rows,
    oldExchange: payload.oldExchange || [],
    cgstPct: payload.cgstPct || 0,
    sgstPct: payload.sgstPct || 0,
    subtotal: totals.subtotal,
    exchangeTotal: totals.exchangeTotal,
    discountType: totals.discountType,
    discountValue: totals.discountValue,
    discountAmount: totals.discountAmount,
    cgstAmt: totals.cgstAmt,
    sgstAmt: totals.sgstAmt,
    roundOff: totals.roundOff,
    grandTotal: totals.grandTotal,
    grandTotalLocked: !!payload.grandTotalLocked,
    isDue: !!payload.isDue,
    payments: payload.payments || [],
    expectedPaymentDate: payload.expectedPaymentDate || '',
    expectedPaymentNote: payload.expectedPaymentNote || ''
  };

  if (isNew) {
    data.invoiceNo = await getNextInvoiceNumber('sale');
    const doc = new SaleBill(data);
    await doc.save(); // triggers pre-validate empty-bill guard
    await safeUpsertCustomer(data);
    if (data.custMobile) {
      await safeRecordLedger({
        customerMobile: data.custMobile,
        date: data.date,
        type: 'sale_created',
        cashDelta: data.grandTotal,
        relatedRecordType: 'sale',
        relatedRecordId: doc._id,
        relatedInvoiceNo: data.invoiceNo
      });
      for (const p of data.payments) {
        await safeRecordLedger({
          customerMobile: data.custMobile,
          date: p.date,
          type: 'payment_received',
          cashDelta: -p.amount,
          relatedRecordType: 'sale',
          relatedRecordId: doc._id,
          relatedInvoiceNo: data.invoiceNo,
          note: p.mode ? `Payment (${p.mode})` : 'Payment'
        });
      }
    }
    return doc.toObject();
  }

  const existing = await SaleBill.findById(payload._id);
  if (!existing) throw new Error('NOT_FOUND: यह bill नहीं मिला।');
  data.invoiceNo = existing.invoiceNo; // invoice numbers are immutable once issued
  data.printedPaymentCount = existing.printedPaymentCount;
  data.revision = existing.everPrinted ? existing.revision + 1 : existing.revision;
  data.everPrinted = existing.everPrinted;
  data.pdfPaths = existing.pdfPaths;
  Object.assign(existing, data);
  await existing.save();
  await safeUpsertCustomer(data);
  return existing.toObject();
}

async function markPrinted(id) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.everPrinted = true;
  doc.printedPaymentCount = (doc.payments || []).length;
  await doc.save();
  return doc.toObject();
}

async function addPdfPath(id, pdfPath) {
  await SaleBill.findByIdAndUpdate(id, { $push: { pdfPaths: pdfPath } });
}

/** Adds a payment with full server-side re-validation against the live remaining balance.
 *  `mode` (cash/upi/bank) is optional — the schema defaults to 'cash' for
 *  every call site that doesn't collect it (only the invoice view modal does). */
async function addPayment(id, { date, amount, mode }) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND: यह bill नहीं मिला।');
  const check = validatePaymentAmount(doc.grandTotal, doc.payments, Number(amount));
  if (!check.ok) throw new Error('PAYMENT_INVALID: ' + check.reason);
  const payment = { date, amount: round2(amount) };
  if (mode) payment.mode = mode;
  doc.payments.push(payment);
  await doc.save();
  if (doc.custMobile) {
    await safeRecordLedger({
      customerMobile: doc.custMobile,
      date,
      type: 'payment_received',
      cashDelta: -payment.amount,
      relatedRecordType: 'sale',
      relatedRecordId: doc._id,
      relatedInvoiceNo: doc.invoiceNo,
      note: mode ? `Payment (${mode})` : 'Payment'
    });
  }
  return doc.toObject();
}

/** Lightweight update for just the "follow up by" tracking fields — the
 *  invoice view modal shouldn't need to re-save the whole bill (rows,
 *  totals, etc.) just to change when the shop expects to be paid. */
async function updateExpectedPayment(id, { expectedPaymentDate, expectedPaymentNote }) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND: यह bill नहीं मिला।');
  doc.expectedPaymentDate = expectedPaymentDate || '';
  doc.expectedPaymentNote = expectedPaymentNote || '';
  await doc.save();
  return doc.toObject();
}

async function markFullyPaid(id) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  const totalPaid = (doc.payments || []).reduce((s, p) => s + p.amount, 0);
  const status = computeStatus(doc.grandTotal, totalPaid);
  const remaining = Math.abs(status.remaining);
  if (remaining <= 0) throw new Error('ALREADY_PAID: यह bill पहले ही पूरा paid है।');
  const today = new Date().toISOString().slice(0, 10);
  doc.isDue = true;
  doc.payments.push({ date: today, amount: round2(remaining) });
  await doc.save();
  if (doc.custMobile) {
    await safeRecordLedger({
      customerMobile: doc.custMobile,
      date: today,
      type: 'payment_received',
      cashDelta: -round2(remaining),
      relatedRecordType: 'sale',
      relatedRecordId: doc._id,
      relatedInvoiceNo: doc.invoiceNo,
      note: 'Marked fully paid'
    });
  }
  return doc.toObject();
}

/** "Mark Completed — No Payment Due" (Part D) — closes a due/partial bill
 *  out without requiring the balance to actually be paid. Removes it from
 *  isDue-based Due-tab queries and writes a `waived` ledger entry so the
 *  customer's balance reflects it immediately, same as a real payment
 *  would, without a fake payment record. */
async function markNoPaymentRequired(id) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  const totalPaid = (doc.payments || []).reduce((s, p) => s + p.amount, 0);
  const status = computeStatus(doc.grandTotal, totalPaid);
  doc.noPaymentRequired = true;
  doc.isDue = false;
  await doc.save();
  if (doc.custMobile && status.remaining > 0) {
    await safeRecordLedger({
      customerMobile: doc.custMobile,
      date: new Date().toISOString().slice(0, 10),
      type: 'waived',
      cashDelta: -status.remaining,
      relatedRecordType: 'sale',
      relatedRecordId: doc._id,
      relatedInvoiceNo: doc.invoiceNo,
      note: 'Marked completed — no payment required'
    });
  }
  return doc.toObject();
}

async function removePayment(id, paymentId) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  const removed = doc.payments.find((p) => String(p._id) === String(paymentId));
  doc.payments = doc.payments.filter((p) => String(p._id) !== String(paymentId));
  await doc.save();
  if (removed && doc.custMobile) {
    await safeRecordLedger({
      customerMobile: doc.custMobile,
      date: new Date().toISOString().slice(0, 10),
      type: 'reversal',
      cashDelta: removed.amount,
      relatedRecordType: 'sale',
      relatedRecordId: doc._id,
      relatedInvoiceNo: doc.invoiceNo,
      note: 'Payment removed'
    });
  }
  return doc.toObject();
}

async function markPaymentsPrintedFull(id) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  doc.payments.forEach((p) => (p.printedInFull = true));
  doc.printedPaymentCount = doc.payments.length;
  await doc.save();
  return doc.toObject();
}

async function markSinglePaymentPrinted(id, paymentId) {
  const doc = await SaleBill.findById(id);
  if (!doc) throw new Error('NOT_FOUND');
  const p = doc.payments.id(paymentId);
  if (p) p.printedSingleAt = new Date();
  await doc.save();
  return doc.toObject();
}

async function getById(id) {
  const doc = await SaleBill.findById(id);
  return doc ? doc.toObject() : null;
}

/** Lists bills with optional filters — used by Saved Records search and Reports. */
async function list(filters = {}) {
  const q = {};
  if (filters.mode) q.mode = filters.mode;
  if (filters.invoiceNo) q.invoiceNo = { $regex: filters.invoiceNo, $options: 'i' };
  if (filters.custName) q.custName = { $regex: filters.custName, $options: 'i' };
  if (filters.date) q.date = filters.date;
  let docs = await SaleBill.find(q).sort({ createdAt: -1 }).lean();
  if (filters.status && filters.status !== 'all') {
    docs = docs.filter((d) => {
      const totalPaid = (d.payments || []).reduce((s, p) => s + p.amount, 0);
      return computeStatus(d.grandTotal, totalPaid).filterKey === filters.status;
    });
  }
  return docs;
}

async function deleteBill(id) {
  await SaleBill.findByIdAndDelete(id);
  try {
    await ledgerService.reverseEntriesFor('sale', id, 'Sale bill deleted');
  } catch (e) {
    console.error('[saleService] ledger reversal on delete failed', e);
  }
}

module.exports = {
  peekNextInvoice,
  saveSaleBill,
  markPrinted,
  addPdfPath,
  addPayment,
  updateExpectedPayment,
  markFullyPaid,
  markNoPaymentRequired,
  removePayment,
  markPaymentsPrintedFull,
  markSinglePaymentPrinted,
  getById,
  list,
  deleteBill
};
