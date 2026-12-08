/**
 * ledgerService.js — the single write/read path for LedgerEntry (see
 * db/models/LedgerEntry.js for the schema and sign convention). Every other
 * service that changes what a customer owes or is credited (saleService,
 * advanceService, orderService, the "mark completed" override, legacy
 * onboarding) calls `recordEntry()` here — nothing writes to the
 * LedgerEntry collection directly anywhere else in the app.
 */
const LedgerEntry = require('../models/LedgerEntry');
const { round2 } = require('./calc');

/** The one write path. Every balance-affecting action in the app calls this. */
async function recordEntry({ customerMobile, date, type, cashDelta = 0, goldFineDelta = 0, relatedRecordType = 'none', relatedRecordId = null, relatedInvoiceNo = '', note = '', legacyRefs }) {
  if (!customerMobile) return null; // no mobile on record → nothing to track against
  const doc = await LedgerEntry.create({
    customerMobile,
    date,
    type,
    cashDelta: round2(cashDelta),
    goldFineDelta: round2(goldFineDelta),
    relatedRecordType,
    relatedRecordId,
    relatedInvoiceNo,
    note,
    legacyRefs
  });
  return doc.toObject();
}

/** Chronological entries plus a running-balance column for both cash and gold. */
async function getCustomerLedger(mobile) {
  const entries = await LedgerEntry.find({ customerMobile: mobile }).sort({ date: 1, createdAt: 1 }).lean();
  let cashRunning = 0;
  let goldRunning = 0;
  return entries.map((e) => {
    cashRunning = round2(cashRunning + e.cashDelta);
    goldRunning = round2(goldRunning + e.goldFineDelta);
    return { ...e, cashBalanceAfter: cashRunning, goldBalanceAfter: goldRunning };
  });
}

/** Fast current totals — same running sum, just the final value. */
async function getCustomerBalances(mobile) {
  const rows = await LedgerEntry.aggregate([
    { $match: { customerMobile: mobile } },
    { $group: { _id: null, cashDue: { $sum: '$cashDelta' }, goldFineGrams: { $sum: '$goldFineDelta' } } }
  ]);
  const r = rows[0] || { cashDue: 0, goldFineGrams: 0 };
  return { cashDue: round2(r.cashDue), goldFineGrams: round2(r.goldFineGrams) };
}

/** Current cash/gold balance for ONE specific bill/order (not the whole
 *  customer) — sums only the ledger entries tied to that exact record.
 *  Used by "Mark Completed — No Payment Due" so it waives just that
 *  record's own remaining share, not the customer's entire balance. */
async function getBalanceForRecord(relatedRecordType, relatedRecordId) {
  const rows = await LedgerEntry.aggregate([
    { $match: { relatedRecordType, relatedRecordId } },
    { $group: { _id: null, cashDue: { $sum: '$cashDelta' }, goldFineGrams: { $sum: '$goldFineDelta' } } }
  ]);
  const r = rows[0] || { cashDue: 0, goldFineGrams: 0 };
  return { cashDue: round2(r.cashDue), goldFineGrams: round2(r.goldFineGrams) };
}

/** Every customer's current totals in one query — used by customerService's
 *  list()/getDetail() so the Customers tab's Due/Gold figures come from the
 *  same ledger as everything else, not a separate live bill-scan. */
async function getAllCustomerBalances() {
  const rows = await LedgerEntry.aggregate([
    { $group: { _id: '$customerMobile', cashDue: { $sum: '$cashDelta' }, goldFineGrams: { $sum: '$goldFineDelta' } } }
  ]);
  const byMobile = {};
  for (const r of rows) byMobile[r._id] = { cashDue: round2(r.cashDue), goldFineGrams: round2(r.goldFineGrams) };
  return byMobile;
}

/**
 * Opening balance = sum of every entry strictly before `fromDate`.
 * Closing balance = opening + sum of every entry inside [fromDate, toDate].
 * Usable for any date range, any day — no "monthly" assumption baked in.
 */
async function monthlyStatement(mobile, fromDate, toDate) {
  const before = await LedgerEntry.aggregate([
    { $match: { customerMobile: mobile, date: { $lt: fromDate } } },
    { $group: { _id: null, cashDue: { $sum: '$cashDelta' }, goldFineGrams: { $sum: '$goldFineDelta' } } }
  ]);
  const opening = before[0] || { cashDue: 0, goldFineGrams: 0 };

  const entries = await LedgerEntry.find({ customerMobile: mobile, date: { $gte: fromDate, $lte: toDate } })
    .sort({ date: 1, createdAt: 1 })
    .lean();

  let cashRunning = round2(opening.cashDue);
  let goldRunning = round2(opening.goldFineGrams);
  const rows = entries.map((e) => {
    cashRunning = round2(cashRunning + e.cashDelta);
    goldRunning = round2(goldRunning + e.goldFineDelta);
    return { ...e, cashBalanceAfter: cashRunning, goldBalanceAfter: goldRunning };
  });

  return {
    fromDate,
    toDate,
    openingCashDue: round2(opening.cashDue),
    openingGoldFineGrams: round2(opening.goldFineGrams),
    entries: rows,
    closingCashDue: cashRunning,
    closingGoldFineGrams: goldRunning
  };
}

/** Same statement, for every customer that has any ledger activity at all
 *  (opening balance nonzero or at least one entry in range) — used by the
 *  Reports tab's "All Customers" monthly statement option. */
async function allCustomersMonthlyStatement(fromDate, toDate) {
  const mobiles = await LedgerEntry.distinct('customerMobile');
  const statements = [];
  for (const mobile of mobiles) {
    const stmt = await monthlyStatement(mobile, fromDate, toDate);
    if (stmt.openingCashDue || stmt.openingGoldFineGrams || stmt.entries.length) {
      statements.push({ customerMobile: mobile, ...stmt });
    }
  }
  return statements;
}

/**
 * Legacy/paper-era onboarding (requirement #7): writes cash and/or gold
 * opening-balance entries, each carrying the "as of" date it was recorded
 * on paper — separate entries so cash and gold stay independently tracked
 * even at the opening-balance stage. `legacyRefs` (old paper invoice
 * numbers making up the cash due) rides on the cash entry.
 */
async function recordLegacyOpeningBalance(mobile, { cashAmount, cashAsOfDate, goldGrams, goldAsOfDate, legacyRefs, note }) {
  const results = [];
  if (cashAmount) {
    results.push(await recordEntry({
      customerMobile: mobile,
      date: cashAsOfDate,
      type: 'opening_balance',
      cashDelta: cashAmount,
      relatedRecordType: 'opening',
      note: note || '',
      legacyRefs: legacyRefs && legacyRefs.length ? legacyRefs : undefined
    }));
  }
  if (goldGrams) {
    results.push(await recordEntry({
      customerMobile: mobile,
      date: goldAsOfDate || cashAsOfDate,
      type: 'opening_balance',
      goldFineDelta: goldGrams,
      relatedRecordType: 'opening',
      note: note || ''
    }));
  }
  return results;
}

/**
 * Writes offsetting entries for everything tied to one bill/slip — used
 * when a bill is deleted. Never deletes the original entries (permanent,
 * auditable history per requirement #8); the reversal is itself a new,
 * separately-visible ledger line.
 */
async function reverseEntriesFor(relatedRecordType, relatedRecordId, note = 'Record deleted') {
  const original = await LedgerEntry.find({ relatedRecordType, relatedRecordId }).lean();
  const reversals = [];
  for (const e of original) {
    if (!e.cashDelta && !e.goldFineDelta) continue;
    reversals.push(await recordEntry({
      customerMobile: e.customerMobile,
      date: new Date().toISOString().slice(0, 10),
      type: 'reversal',
      cashDelta: -e.cashDelta,
      goldFineDelta: -e.goldFineDelta,
      relatedRecordType,
      relatedRecordId,
      relatedInvoiceNo: e.relatedInvoiceNo,
      note
    }));
  }
  return reversals;
}

/**
 * Reverses exactly ONE ledger entry (a shop-initiated correction from the
 * Customer ledger table, not tied to a whole record being deleted) — same
 * "add an offsetting entry, never touch the original" rule as
 * reverseEntriesFor(), just keyed by one entry's own id. Refuses to
 * reverse a reversal (no point, and avoids a confusing chain).
 */
async function reverseEntry(entryId, note = 'Manually reversed') {
  const original = await LedgerEntry.findById(entryId).lean();
  if (!original) throw new Error('NOT_FOUND: यह ledger entry नहीं मिली।');
  if (original.type === 'reversal') throw new Error('ALREADY_REVERSAL: एक reversal को दोबारा reverse नहीं किया जा सकता।');
  return recordEntry({
    customerMobile: original.customerMobile,
    date: new Date().toISOString().slice(0, 10),
    type: 'reversal',
    cashDelta: -original.cashDelta,
    goldFineDelta: -original.goldFineDelta,
    relatedRecordType: original.relatedRecordType,
    relatedRecordId: original.relatedRecordId,
    relatedInvoiceNo: original.relatedInvoiceNo,
    note
  });
}

module.exports = {
  recordEntry,
  getCustomerLedger,
  getCustomerBalances,
  getBalanceForRecord,
  getAllCustomerBalances,
  monthlyStatement,
  allCustomersMonthlyStatement,
  recordLegacyOpeningBalance,
  reverseEntriesFor,
  reverseEntry
};
