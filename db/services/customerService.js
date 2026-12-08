/**
 * customerService.js — Phase 2 Part F. Customers are auto-created (never
 * auto-overwritten) the moment any bill is saved with a mobile number —
 * see upsertFromBill(), called from all 5 bill save services. list()/
 * getDetail() compute stats in plain JS over lean queries (not a Mongo
 * aggregation pipeline) — matches reportService.js's existing style, and
 * is plenty fast at a single shop's realistic scale.
 */
const Customer = require('../models/Customer');
const SaleBill = require('../models/SaleBill');
const AdvanceBooking = require('../models/AdvanceBooking');
const OrderReceipt = require('../models/OrderReceipt');
const OldSaleReceipt = require('../models/OldSaleReceipt');
const JobCard = require('../models/JobCard');
const LedgerEntry = require('../models/LedgerEntry');
const { computeStatus, round2 } = require('./calc');
const ledgerService = require('./ledgerService');

/** Creates a Customer the first time this mobile number is seen. Never
 *  updates an existing one — a shop-edited name/address must never be
 *  silently reverted by a later bill's (possibly stale) values. No-op on
 *  a blank mobile (linking is optional, not mandatory — Part F.3). */
async function upsertFromBill({ custMobile, custName, custAddress }) {
  const mobile = (custMobile || '').trim();
  if (!mobile) return null;
  const existing = await Customer.findOne({ mobile });
  if (existing) return existing;
  return Customer.create({ mobile, name: (custName || '').trim(), address: (custAddress || '').trim() });
}

async function updateProfile(mobile, { name, address, altPhone, city, gstin, notes, referredByMobile }) {
  const doc = await Customer.findOneAndUpdate(
    { mobile },
    {
      name: (name || '').trim(),
      address: (address || '').trim(),
      altPhone: (altPhone || '').trim(),
      city: (city || '').trim(),
      gstin: (gstin || '').trim(),
      notes: (notes || '').trim(),
      referredByMobile: (referredByMobile || '').trim()
    },
    { new: true }
  );
  if (!doc) throw new Error('NOT_FOUND');
  return doc.toObject();
}

/**
 * Manual "+ Add Customer" entry point (requirement #6/#7) — the only place
 * a Customer can be created without an accompanying bill, for onboarding
 * someone who already has paper-era history but no digital bill yet.
 * `openingBalance` (optional) is handed straight to
 * ledgerService.recordLegacyOpeningBalance() so cash/gold opening figures
 * enter the same live ledger as every other transaction, per requirement #7.
 */
async function createCustomer({ mobile, name, address, altPhone, city, gstin, notes, referredByMobile, openingBalance }) {
  const cleanMobile = (mobile || '').trim();
  if (!cleanMobile) throw new Error('VALIDATION: Mobile number is required.');
  const existing = await Customer.findOne({ mobile: cleanMobile });
  if (existing) throw new Error('DUPLICATE: इस mobile number वाला customer पहले से मौजूद है।');

  const doc = await Customer.create({
    mobile: cleanMobile,
    name: (name || '').trim(),
    address: (address || '').trim(),
    altPhone: (altPhone || '').trim(),
    city: (city || '').trim(),
    gstin: (gstin || '').trim(),
    notes: (notes || '').trim(),
    referredByMobile: (referredByMobile || '').trim()
  });

  if (openingBalance && (openingBalance.cashAmount || openingBalance.goldGrams)) {
    await ledgerService.recordLegacyOpeningBalance(cleanMobile, openingBalance);
  }

  return doc.toObject();
}

/** Fetches all 5 bill types' custMobile/date/money fields once and reduces
 *  them into a per-mobile stats map, reused by both list() and getDetail().
 *  `currentDue` and `goldFineGrams` come from the ledger (ledgerService),
 *  not a bill-collection scan — the ledger is the complete picture
 *  (it also carries opening/legacy balances that no bill scan could ever
 *  see; see db/backfillLedger.js for how pre-ledger bills are covered
 *  too). totalSpent/advanceOutstanding/billCount/lastActivityDate stay as
 *  plain bill-collection scans since those aren't "due" concepts. */
async function fetchStatsByMobile() {
  const [sales, advances, orders, oldsales, jobs, ledgerBalances] = await Promise.all([
    SaleBill.find({ custMobile: { $ne: '' } }, { custMobile: 1, grandTotal: 1, date: 1 }).lean(),
    AdvanceBooking.find({ custMobile: { $ne: '' } }, { custMobile: 1, payments: 1, date: 1 }).lean(),
    OrderReceipt.find({ custMobile: { $ne: '' } }, { custMobile: 1, date: 1 }).lean(),
    OldSaleReceipt.find({ custMobile: { $ne: '' } }, { custMobile: 1, date: 1 }).lean(),
    JobCard.find({ custMobile: { $ne: '' } }, { custMobile: 1, dateReceived: 1 }).lean(),
    ledgerService.getAllCustomerBalances()
  ]);

  const byMobile = {};
  function bucket(mobile) {
    return byMobile[mobile] || (byMobile[mobile] = { totalSpent: 0, currentDue: 0, goldFineGrams: 0, advanceOutstanding: 0, billCount: 0, lastActivityDate: '' });
  }
  function noteDate(b, date) {
    if (date && date > b.lastActivityDate) b.lastActivityDate = date;
  }

  for (const s of sales) {
    const b = bucket(s.custMobile);
    b.totalSpent = round2(b.totalSpent + s.grandTotal);
    b.billCount++;
    noteDate(b, s.date);
  }
  for (const a of advances) {
    const b = bucket(a.custMobile);
    b.advanceOutstanding = round2(b.advanceOutstanding + (a.payments || []).reduce((sum, p) => sum + p.amount, 0));
    b.billCount++;
    noteDate(b, a.date);
  }
  for (const o of orders) { const b = bucket(o.custMobile); b.billCount++; noteDate(b, o.date); }
  for (const os of oldsales) { const b = bucket(os.custMobile); b.billCount++; noteDate(b, os.date); }
  for (const j of jobs) { const b = bucket(j.custMobile); b.billCount++; noteDate(b, j.dateReceived); }

  for (const mobile of Object.keys(ledgerBalances)) {
    const b = bucket(mobile);
    b.currentDue = Math.max(0, ledgerBalances[mobile].cashDue);
    b.goldFineGrams = ledgerBalances[mobile].goldFineGrams;
  }

  return byMobile;
}

const EMPTY_STATS = { totalSpent: 0, currentDue: 0, goldFineGrams: 0, advanceOutstanding: 0, billCount: 0, lastActivityDate: '' };

/** Full customer list with lifetime stats — search/sort/filter is left to
 *  the renderer (small dataset at this app's scale). */
async function list() {
  const [customers, statsByMobile] = await Promise.all([Customer.find({}).lean(), fetchStatsByMobile()]);
  return customers.map((c) => ({
    mobile: c.mobile,
    name: c.name,
    address: c.address,
    ...(statsByMobile[c.mobile] || EMPTY_STATS)
  }));
}

/** One customer's profile + stats + full chronological bill history across
 *  all 5 types, for the detail view (Part F.2). */
async function getDetail(mobile) {
  const customer = await Customer.findOne({ mobile }).lean();
  if (!customer) return null;

  const [sales, advances, orders, oldsales, jobs] = await Promise.all([
    SaleBill.find({ custMobile: mobile }).lean(),
    AdvanceBooking.find({ custMobile: mobile }).lean(),
    OrderReceipt.find({ custMobile: mobile }).lean(),
    OldSaleReceipt.find({ custMobile: mobile }).lean(),
    JobCard.find({ custMobile: mobile }).lean()
  ]);

  let totalSpent = 0, advanceOutstanding = 0;
  const history = [];

  for (const b of sales) {
    totalSpent = round2(totalSpent + b.grandTotal);
    const totalPaid = (b.payments || []).reduce((s, p) => s + p.amount, 0);
    const status = computeStatus(b.grandTotal, totalPaid);
    history.push({ recordType: 'sale', id: b._id, invoiceNo: b.invoiceNo, date: b.date, amount: b.grandTotal, status: status.kind, remaining: status.remaining });
  }
  for (const b of advances) {
    const total = (b.payments || []).reduce((s, p) => s + p.amount, 0);
    advanceOutstanding = round2(advanceOutstanding + total);
    history.push({ recordType: 'advance', id: b._id, invoiceNo: b.invoiceNo, date: b.date, amount: total });
  }
  for (const b of orders) {
    const amount = b.stage === 'completed' ? b.finalTotalValue : b.estimatedValue;
    history.push({ recordType: 'order', id: b._id, invoiceNo: b.invoiceNo, date: b.date, amount, stage: b.stage });
  }
  for (const b of oldsales) {
    history.push({ recordType: 'oldsale', id: b._id, invoiceNo: b.invoiceNo, date: b.date, amount: b.totalAmount });
  }
  for (const b of jobs) {
    history.push({ recordType: 'jobcard', id: b._id, invoiceNo: b.invoiceNo, date: b.dateReceived, amount: b.charge, status: b.status });
  }
  history.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  const referredBy = customer.referredByMobile ? await Customer.findOne({ mobile: customer.referredByMobile }).lean() : null;
  const { cashDue, goldFineGrams } = await ledgerService.getCustomerBalances(mobile);

  return {
    customer,
    referredByName: referredBy ? referredBy.name : '',
    stats: { totalSpent, currentDue: Math.max(0, cashDue), goldFineGrams, advanceOutstanding, billCount: history.length },
    history
  };
}

/**
 * Distributes one payment across a customer's open Sale bills, oldest
 * first (FIFO) — the Customer Detail page's "Add Payment". Rejects if the
 * amount exceeds total outstanding, the same safety rule
 * validatePaymentAmount() already applies to single-bill payments — no
 * partial allocation of an over-large amount, the shop re-enters a
 * smaller one.
 */
async function allocatePaymentFIFO(mobile, { amount, date, mode }) {
  const amt = round2(Number(amount));
  if (!amt || amt <= 0) throw new Error('PAYMENT_INVALID: भुगतान राशि शून्य से अधिक होनी चाहिए।');

  const bills = await SaleBill.find({ custMobile: mobile }).sort({ date: 1 });
  const openBills = bills
    .map((doc) => {
      const totalPaid = (doc.payments || []).reduce((s, p) => s + p.amount, 0);
      const status = computeStatus(doc.grandTotal, totalPaid);
      return { doc, remaining: status.remaining, kind: status.kind };
    })
    .filter((b) => b.kind === 'due' || b.kind === 'partial');

  const totalOutstanding = round2(openBills.reduce((s, b) => s + b.remaining, 0));
  if (totalOutstanding <= 0) {
    throw new Error('PAYMENT_INVALID: इस customer का कोई due/partial bill नहीं है।');
  }
  if (amt > totalOutstanding + 0.01) {
    throw new Error(`PAYMENT_INVALID: भुगतान राशि (${amt}) कुल बकाया (${totalOutstanding}) से अधिक नहीं हो सकती।`);
  }

  let remainingToApply = amt;
  const breakdown = [];
  for (const b of openBills) {
    if (remainingToApply <= 0) break;
    const applied = round2(Math.min(b.remaining, remainingToApply));
    if (applied <= 0) continue;
    const payment = { date, amount: applied };
    if (mode) payment.mode = mode;
    b.doc.payments.push(payment);
    await b.doc.save();
    remainingToApply = round2(remainingToApply - applied);
    breakdown.push({ invoiceNo: b.doc.invoiceNo, applied, remainingAfter: round2(b.remaining - applied) });
    try {
      await ledgerService.recordEntry({
        customerMobile: mobile,
        date,
        type: 'payment_received',
        cashDelta: -applied,
        relatedRecordType: 'sale',
        relatedRecordId: b.doc._id,
        relatedInvoiceNo: b.doc.invoiceNo,
        note: mode ? `FIFO payment (${mode})` : 'FIFO payment'
      });
    } catch (e) {
      console.error('[customerService] ledger entry failed for FIFO payment', e);
    }
  }

  return { totalApplied: round2(amt - remainingToApply), breakdown };
}

/**
 * Blocks deletion if the customer has any bill/order/etc. record — a
 * customer with real transaction history should have those cleared first
 * rather than silently orphaning them, since bills reference `custMobile`
 * as plain text (not a foreign key), so nothing else would notice they're
 * gone. Ledger entries alone (e.g. just an opening balance, no bills yet)
 * don't block deletion — they're deleted along with the customer.
 */
async function deleteCustomer(mobile) {
  const [saleCount, advanceCount, orderCount, oldsaleCount, jobCount] = await Promise.all([
    SaleBill.countDocuments({ custMobile: mobile }),
    AdvanceBooking.countDocuments({ custMobile: mobile }),
    OrderReceipt.countDocuments({ custMobile: mobile }),
    OldSaleReceipt.countDocuments({ custMobile: mobile }),
    JobCard.countDocuments({ custMobile: mobile })
  ]);
  const totalBills = saleCount + advanceCount + orderCount + oldsaleCount + jobCount;
  if (totalBills > 0) {
    throw new Error(`HAS_BILLS: इस customer के ${totalBills} bill/order मौजूद हैं — पहले उन्हें delete करें।`);
  }
  const deleted = await Customer.findOneAndDelete({ mobile });
  if (!deleted) throw new Error('NOT_FOUND');
  await LedgerEntry.deleteMany({ customerMobile: mobile });
  return { ok: true };
}

module.exports = { upsertFromBill, updateProfile, createCustomer, list, getDetail, allocatePaymentFIFO, deleteCustomer };
