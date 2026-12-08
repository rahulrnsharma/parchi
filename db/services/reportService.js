const SaleBill = require('../models/SaleBill');
const AdvanceBooking = require('../models/AdvanceBooking');
const OrderReceipt = require('../models/OrderReceipt');
const JobCard = require('../models/JobCard');
const { computeStatus, round2 } = require('./calc');

/** In-progress orders (booked, not yet completed, not waived) with a real
 *  outstanding balance — shaped to match dueByBill()'s Sale-bill rows so
 *  the Due tab can show both types in one list, tagged `recordType`. Orders
 *  only carry a real due balance once booked (estimation stage has none,
 *  per requirement #2) — completed orders with a leftover balance are
 *  included too, since that's still money owed. */
async function dueOrders() {
  const orders = await OrderReceipt.find({ stage: { $in: ['booked', 'completed'] }, noPaymentRequired: false }).lean();
  return orders
    .map((o) => {
      const totalPaid = (o.payments || []).reduce((s, p) => s + p.amount, 0);
      const goldApplied = (o.metalAdvances || []).reduce((s, m) => s + m.fineWeight, 0);
      const value = o.stage === 'completed' ? o.finalTotalValue : o.estimatedValue;
      const rate = o.stage === 'completed' ? o.finalRate : (o.lockedRate || 0);
      const remaining = round2(value - totalPaid - goldApplied * rate);
      return {
        id: o._id,
        invoiceNo: o.invoiceNo,
        date: o.date,
        custName: o.custName,
        custMobile: o.custMobile,
        grandTotal: value,
        totalPaid: round2(totalPaid),
        remaining,
        status: remaining <= 0 ? 'paid' : totalPaid > 0 ? 'partial' : 'due',
        expectedPaymentDate: o.stage === 'booked' ? o.bookingDate : o.deliveryDate,
        expectedPaymentNote: '',
        recordType: 'order'
      };
    })
    .filter((r) => r.remaining > 0);
}

/** Udhaar (Due) Report — grouped BY BILL. Every sale bill that is due/partial/advance,
 *  plus in-progress Orders with a real balance (see dueOrders()), tagged by
 *  `recordType` so the Due tab can distinguish them. */
async function dueByBill() {
  const bills = await SaleBill.find({ $or: [{ isDue: true }, { grandTotal: { $lt: 0 } }] })
    .sort({ date: -1 })
    .lean();
  const saleRows = bills
    .map((b) => {
      const totalPaid = (b.payments || []).reduce((s, p) => s + p.amount, 0);
      const status = computeStatus(b.grandTotal, totalPaid);
      return {
        id: b._id,
        invoiceNo: b.invoiceNo,
        date: b.date,
        custName: b.custName,
        custMobile: b.custMobile,
        grandTotal: b.grandTotal,
        totalPaid: round2(totalPaid),
        remaining: status.remaining,
        status: status.kind,
        expectedPaymentDate: b.expectedPaymentDate || '',
        expectedPaymentNote: b.expectedPaymentNote || '',
        recordType: 'sale'
      };
    })
    .filter((r) => r.status !== 'paid' && r.status !== 'advance_settled');

  const orderRows = await dueOrders();
  return saleRows.concat(orderRows).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
}

/** Overdue — due/partial bills whose "expected by" date has already passed. */
async function overdueByBill() {
  const todayStr = new Date().toISOString().slice(0, 10);
  const rows = await dueByBill();
  return rows.filter((r) => r.expectedPaymentDate && r.expectedPaymentDate < todayStr);
}

/** Due tab summary tiles: total outstanding, this month's new due, this
 *  month's collected (payments received this month, on ANY bill regardless
 *  of when that bill was created). */
async function dueSummaryTotals() {
  const monthPrefix = new Date().toISOString().slice(0, 7); // 'YYYY-MM'
  const dueRows = await dueByBill();
  const totalOutstanding = round2(dueRows.reduce((s, r) => s + r.remaining, 0));
  const thisMonthNewDue = round2(
    dueRows.filter((r) => r.date.startsWith(monthPrefix)).reduce((s, r) => s + r.remaining, 0)
  );

  const [bills, orders] = await Promise.all([
    SaleBill.find({}, { payments: 1 }).lean(),
    OrderReceipt.find({}, { payments: 1 }).lean()
  ]);
  let thisMonthCollected = 0;
  for (const b of bills) {
    for (const p of b.payments || []) {
      if (String(p.date || '').startsWith(monthPrefix)) thisMonthCollected += p.amount;
    }
  }
  for (const o of orders) {
    for (const p of o.payments || []) {
      if (String(p.date || '').startsWith(monthPrefix)) thisMonthCollected += p.amount;
    }
  }
  return { totalOutstanding, thisMonthNewDue, thisMonthCollected: round2(thisMonthCollected) };
}

/** Udhaar (Due) Report — grouped BY CUSTOMER, with a running total per customer. */
async function dueByCustomer() {
  const rows = await dueByBill();
  const byCustomer = {};
  for (const r of rows) {
    const key = (r.custName || 'Unknown').trim() || 'Unknown';
    if (!byCustomer[key]) {
      byCustomer[key] = { custName: key, custMobile: r.custMobile, totalRemaining: 0, bills: [] };
    }
    byCustomer[key].totalRemaining = round2(byCustomer[key].totalRemaining + r.remaining);
    byCustomer[key].bills.push(r);
    if (!byCustomer[key].custMobile && r.custMobile) byCustomer[key].custMobile = r.custMobile;
  }
  return Object.values(byCustomer).sort((a, b) => b.totalRemaining - a.totalRemaining);
}

/**
 * Sales Summary — totals for a date range, split by Estimation vs GST.
 * `cashCollected` sums payments actually RECEIVED within the range (by the
 * payment's own date, same reasoning as dueSummaryTotals()'s "this month's
 * collected" — a payment on an older bill still counts); everything else
 * is scoped by the bill's own `date` falling in the range.
 */
async function salesSummary(fromDate, toDate) {
  const q = {};
  if (fromDate || toDate) {
    q.date = {};
    if (fromDate) q.date.$gte = fromDate;
    if (toDate) q.date.$lte = toDate;
  }
  const bills = await SaleBill.find(q).lean();
  const summary = {
    totalBills: bills.length,
    estimationBills: 0,
    gstBills: 0,
    totalSalesValue: 0,
    totalGstCollected: 0,
    totalMakingCollected: 0,
    totalOldExchangeValue: 0,
    udhaarGiven: 0,
    cashCollected: 0
  };
  for (const b of bills) {
    if (b.mode === 'gst') {
      summary.gstBills++;
      summary.totalGstCollected = round2(summary.totalGstCollected + (b.cgstAmt || 0) + (b.sgstAmt || 0));
    } else {
      summary.estimationBills++;
    }
    summary.totalSalesValue = round2(summary.totalSalesValue + b.grandTotal);
    summary.totalOldExchangeValue = round2(summary.totalOldExchangeValue + (b.exchangeTotal || 0));
    if (b.isDue) summary.udhaarGiven = round2(summary.udhaarGiven + Math.max(0, b.grandTotal));
    for (const r of b.rows || []) {
      summary.totalMakingCollected = round2(summary.totalMakingCollected + (r.makingAmount || 0));
    }
  }

  // Cash/UPI collected needs its own query — a payment can land on a date
  // outside the bill's own `date` range filter above (e.g. a due bill from
  // last month paid off this month), so this scans by payment date instead.
  const paymentQ = {};
  if (fromDate || toDate) {
    paymentQ['payments.date'] = {};
    if (fromDate) paymentQ['payments.date'].$gte = fromDate;
    if (toDate) paymentQ['payments.date'].$lte = toDate;
  }
  const billsWithPayments = await SaleBill.find(paymentQ, { payments: 1 }).lean();
  for (const b of billsWithPayments) {
    for (const p of b.payments || []) {
      const inRange = (!fromDate || p.date >= fromDate) && (!toDate || p.date <= toDate);
      if (inRange) summary.cashCollected = round2(summary.cashCollected + p.amount);
    }
  }

  return summary;
}

/** Outstanding advance bookings (advance received, item not yet delivered/settled). */
async function advanceOutstanding() {
  const docs = await AdvanceBooking.find().sort({ date: -1 }).lean();
  return docs.map((d) => ({
    id: d._id,
    invoiceNo: d.invoiceNo,
    date: d.date,
    custName: d.custName,
    custMobile: d.custMobile,
    itemDesc: d.itemDesc,
    totalAdvance: round2((d.payments || []).reduce((s, p) => s + p.amount, 0))
  }));
}

/** Pending job cards (repair/polish jobs not yet delivered). */
async function pendingJobCards() {
  const docs = await JobCard.find({ status: { $ne: 'delivered' } }).sort({ dateReceived: -1 }).lean();
  return docs;
}

module.exports = {
  dueByBill,
  overdueByBill,
  dueSummaryTotals,
  dueByCustomer,
  salesSummary,
  advanceOutstanding,
  pendingJobCards
};
// Monthly Statement (requirement #9) lives in ledgerService.js, not here —
// it's a ledger read (opening/closing balance, running total), not a
// bill-collection scan like everything above. See main/ipcHandlers.js's
// `reports:monthlyStatement` / `reports:allCustomersMonthlyStatement`.
