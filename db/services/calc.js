/**
 * calc.js — pure, side-effect-free calculation functions. These are the
 * single source of truth for all money math in the app (both the renderer's
 * live preview AND the server-side save path use these, so numbers can never
 * drift apart between what the user sees and what gets persisted).
 */

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

/** Computes one sale-bill row's amount from its inputs (or respects a manual lock).
 *  `otherChargeAmount` (e.g. a Hallmarking charge) adds into the weight/rate-
 *  derived total below. Service rows and locked rows already treat `amount`
 *  as the shop's own final typed number (see isRowLocked() on the renderer
 *  side, which lumps both cases together the same way) — otherChargeAmount
 *  is still stored on those rows for the record, just not auto-added on
 *  top of a number the shop explicitly typed. */
function computeRowAmount(row) {
  const otherCharge = round2(Number(row.otherChargeAmount) || 0);
  if (row.material === 'service' || row.locked) {
    return { amount: round2((row.amount || 0)), makingAmount: 0, otherChargeAmount: otherCharge };
  }
  const netWt = Number(row.netWt) || 0;
  const rate = Number(row.rate) || 0;
  const base = netWt * rate;
  let making = 0;
  if (row.makingType === 'percent') making = (base * (Number(row.makingValue) || 0)) / 100;
  else if (row.makingType === 'pergram') making = netWt * (Number(row.makingValue) || 0);
  else if (row.makingType === 'lumpsum') making = Number(row.makingValue) || 0;
  return { amount: round2(base + making + otherCharge), makingAmount: round2(making), otherChargeAmount: otherCharge };
}

/** Recomputes every derived total for a sale bill from its rows/exchange/GST inputs. */
function computeSaleTotals(bill) {
  let subtotal = 0;
  const rows = (bill.rows || []).map((r) => {
    const { amount, makingAmount } = computeRowAmount(r);
    subtotal += amount;
    return { ...r, amount, makingAmount };
  });

  const exchangeTotal = round2((bill.oldExchange || []).reduce((s, e) => s + (Number(e.amount) || 0), 0));

  const discountType = bill.discountType === 'percent' ? 'percent' : 'flat';
  const discountValue = Number(bill.discountValue) || 0;
  const discountAmount = round2(discountType === 'percent' ? (subtotal * discountValue) / 100 : discountValue);

  let cgstAmt = 0;
  let sgstAmt = 0;
  if (bill.mode === 'gst') {
    cgstAmt = round2((subtotal * (Number(bill.cgstPct) || 0)) / 100);
    sgstAmt = round2((subtotal * (Number(bill.sgstPct) || 0)) / 100);
  }

  const preRound = subtotal + cgstAmt + sgstAmt - exchangeTotal - discountAmount;
  const autoGrand = Math.round(preRound);
  const roundOff = round2(autoGrand - preRound);
  const grandTotal = bill.grandTotalLocked ? round2(bill.grandTotal) : autoGrand;

  return {
    rows,
    subtotal: round2(subtotal),
    exchangeTotal,
    discountType,
    discountValue,
    discountAmount,
    cgstAmt,
    sgstAmt,
    roundOff,
    grandTotal
  };
}

/** Due / Partial / Paid / Advance status — grandTotal<0 means the shop owes the customer. */
function computeStatus(grandTotal, totalPaid) {
  if (grandTotal < 0) {
    const owed = Math.abs(grandTotal);
    const remaining = round2(owed - totalPaid);
    return { kind: remaining <= 0 ? 'advance_settled' : 'advance', filterKey: 'advance', remaining, owed };
  }
  const remaining = round2(grandTotal - totalPaid);
  if (remaining <= 0) return { kind: 'paid', filterKey: 'paid', remaining: 0 };
  if (totalPaid > 0) return { kind: 'partial', filterKey: 'partial', remaining };
  return { kind: 'due', filterKey: 'due', remaining };
}

/** Guards against ever recording a payment larger than what's actually owed. */
function validatePaymentAmount(grandTotal, existingPayments, newAmount) {
  const totalPaid = (existingPayments || []).reduce((s, p) => s + p.amount, 0);
  const status = computeStatus(grandTotal, totalPaid);
  const maxAllowed = Math.abs(status.remaining);
  if (newAmount <= 0) return { ok: false, reason: 'Payment amount must be greater than zero.' };
  if (newAmount > maxAllowed + 0.01) {
    return { ok: false, reason: `Payment cannot exceed the remaining balance (${maxAllowed.toFixed(2)}).`, maxAllowed };
  }
  return { ok: true };
}

module.exports = { round2, computeRowAmount, computeSaleTotals, computeStatus, validatePaymentAmount };
