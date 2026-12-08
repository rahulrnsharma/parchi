/**
 * otherReceipts.js — Advance Booking / Order Receipt / Old Sale Receipt / Job Card.
 * Reached via the "Other Receipts" tab, which shows a 4-button chooser first.
 */
function showOtherForm(kind) {
  ['advanceForm', 'orderForm', 'oldsaleForm', 'jobcardForm'].forEach((id) => (document.getElementById(id).style.display = 'none'));
  document.getElementById('otherMenuCard').style.display = kind ? 'none' : 'block';
  if (kind === 'advance') { document.getElementById('advanceForm').style.display = 'block'; resetAdvanceForm(); }
  if (kind === 'order') { document.getElementById('orderForm').style.display = 'block'; resetOrderForm(); }
  if (kind === 'oldsale') { document.getElementById('oldsaleForm').style.display = 'block'; resetOsrForm(); }
  if (kind === 'jobcard') { document.getElementById('jobcardForm').style.display = 'block'; resetJobForm(); }
  window.api.state.save({ activeOtherForm: kind || null });
}

/* ===================== ADVANCE BOOKING ===================== */
let advPayments = [];
let editingAdvanceId = null;

async function resetAdvanceForm() {
  editingAdvanceId = null;
  const nextInv = await callApi(window.api.advance.peekNextInvoice());
  document.getElementById('advInvoiceNo').value = nextInv || 'ADV-101';
  document.getElementById('advDate').value = todayStr();
  ['advCustName', 'advCustMobile', 'advCustAddress', 'advItemDesc', 'advNote'].forEach((id) => (document.getElementById(id).value = ''));
  advPayments = [];
  renderAdvPayments();
  document.getElementById('advPreviewBox').style.display = 'none';
  document.getElementById('advQrInclude').checked = true;
  document.getElementById('advQrAmount').value = '';
  document.querySelectorAll('#advanceForm .titlecase-in').forEach(attachTitleCase);
  attachCustomerAutocomplete(document.getElementById('advCustName'), document.getElementById('advCustNameAcList'), document.getElementById('advCustName'), document.getElementById('advCustMobile'), document.getElementById('advCustAddress'));
  attachCustomerAutocomplete(document.getElementById('advCustMobile'), document.getElementById('advCustMobileAcList'), document.getElementById('advCustName'), document.getElementById('advCustMobile'), document.getElementById('advCustAddress'));
}
function addAdvPayment() {
  const d = document.getElementById('advPayDate').value;
  const a = parseFloat(document.getElementById('advPayAmt').value);
  if (!d || !a || a <= 0) { toast(currentLang === 'hi' ? 'सही Date/Amount डालें' : 'Enter a valid date/amount', true); return; }
  advPayments.push({ date: d, amount: a });
  document.getElementById('advPayAmt').value = '';
  renderAdvPayments();
}
function removeAdvPayment(idx) { advPayments.splice(idx, 1); renderAdvPayments(); }
function renderAdvPayments() {
  const el = document.getElementById('advPaymentsList');
  el.innerHTML = advPayments.length
    ? advPayments.map((p, i) => `<div class="payment-row">${p.date} - ${fmtMoney(p.amount)} <button type="button" class="rm-row-btn" onclick="removeAdvPayment(${i})">X</button></div>`).join('')
    : `<div style="color:#888;font-size:12px;">${currentLang === 'hi' ? 'अभी कोई payment नहीं' : 'No payments yet'}</div>`;
  document.getElementById('advTotalDisp').textContent = fmtMoney(advPayments.reduce((s, p) => s + p.amount, 0));
}
function buildAdvanceHtml(rec, opts) {
  opts = opts || {};
  const template = opts.template || cachedShopConfig?.defaultTemplate || 'classic-7x8';
  const showQr = opts.showQr !== false;
  const shop = cachedShopConfig || {};
  const total = (rec.payments || []).reduce((s, p) => s + p.amount, 0);
  return `<div class="bill-print template-${template}"><div class="copy-banner">__COPY_LABEL__</div>
    <div class="bp-header"><div class="shopname">${escapeHtml(shop.shopName || '')}</div><div class="addr">${escapeHtml(shop.address || '')}</div><div style="font-size:12px;font-weight:700;">ADVANCE BOOKING RECEIPT</div></div>
    <div class="bp-meta"><span>${t('invoice_no_label')}: <b>${escapeHtml(rec.invoiceNo)}</b></span><span>${t('date_label')}: <b>${rec.date}</b></span></div>
    <div style="font-size:11px;">${t('cust_name_label')}: ${escapeHtml(rec.custName)} ${rec.custMobile ? ' | Mob: ' + escapeHtml(rec.custMobile) : ''}</div>
    ${rec.custAddress ? `<div style="font-size:11px;">${t('cust_address_label')}: ${escapeHtml(rec.custAddress)}</div>` : ''}
    <div style="font-size:11px;margin-top:6px;">Item: ${escapeHtml(rec.itemDesc)}</div>
    ${rec.note ? `<div style="font-size:11px;">Note: ${escapeHtml(rec.note)}</div>` : ''}
    <table><thead><tr><th>#</th><th>${t('date_label')}</th><th>${t('th_amount')}</th></tr></thead><tbody>${(rec.payments || []).map((p, i) => `<tr><td>${i + 1}</td><td>${p.date}</td><td>${fmtMoney(p.amount)}</td></tr>`).join('')}</tbody></table>
    <div class="bp-totals"><div class="g"><span>Total Advance</span><span>${fmtMoney(total)}</span></div></div>
    <div class="bp-foot"><div></div>${showQr ? qrInlineHtmlPlaceholder(opts.qrAmount) : ''}<div style="text-align:right;">For: ${escapeHtml(shop.shopName || '').toUpperCase()}<div class="sign-line"></div></div></div>
  </div>`;
}
const saveAdvanceForm = guardedSave(async function saveAdvanceForm(copies) {
  if (!document.getElementById('advItemDesc').value.trim()) { toast(currentLang === 'hi' ? 'Item/Booking का विवरण ज़रूरी है' : 'Item description is required', true); return; }
  const payload = {
    _id: editingAdvanceId || undefined,
    invoiceNo: document.getElementById('advInvoiceNo').value,
    date: document.getElementById('advDate').value,
    custName: document.getElementById('advCustName').value,
    custMobile: document.getElementById('advCustMobile').value,
    custAddress: document.getElementById('advCustAddress').value,
    itemDesc: document.getElementById('advItemDesc').value,
    note: document.getElementById('advNote').value,
    payments: advPayments.slice()
  };
  const saved = await callApi(window.api.advance.save(payload), 'Save failed');
  if (!saved) return;
  const pdfResult = await callApi(window.api.advance.generatePdf(saved._id));
  if (!pdfResult) toast(currentLang === 'hi' ? 'PDF save नहीं हो पाई' : 'PDF could not be saved', true);
  if (copies) {
    await printHtml(null, copies, `Advance-${saved.invoiceNo}`, null, {
      recordType: 'advance', record: saved, buildFn: buildAdvanceHtml, opts: getQrOpts('advQrInclude', 'advQrAmount', 0)
    });
  }
  toast(currentLang === 'hi' ? 'Receipt save हो गई' : 'Receipt saved');
  showOtherForm(null);
  if (typeof refreshSavedRecords === 'function') refreshSavedRecords();
});
/** Shared by the Preview panel and the Ctrl+P shortcut (see app.js). */
function getAdvanceFormRecord() {
  return { invoiceNo: document.getElementById('advInvoiceNo').value, date: document.getElementById('advDate').value, custName: document.getElementById('advCustName').value, custMobile: document.getElementById('advCustMobile').value, custAddress: document.getElementById('advCustAddress').value, itemDesc: document.getElementById('advItemDesc').value, note: document.getElementById('advNote').value, payments: advPayments };
}
function showAdvancePreview() {
  const rec = getAdvanceFormRecord();
  const box = document.getElementById('advPreviewBox');
  box.innerHTML = `<h3>${t('preview_btn')}</h3>` + buildAdvanceHtml(rec).replace('__COPY_LABEL__', 'PREVIEW');
  box.style.display = 'block';
}

/* ===================== ORDER RECEIPT (estimation → booked → completed) =====================
 * This form only ever creates/edits the ESTIMATION stage (requirement #2 —
 * non-binding, no payment). Booking and completion happen later from the
 * Customers tab's order lifecycle modal (see invoiceModal.js), on the SAME
 * document/invoice number — never a new one. buildOrderHtml() below still
 * has to render all three stages though, since it's reused for reprints of
 * orders at any stage from Saved Bills / Customer history. */
let editingOrderId = null;
async function resetOrderForm() {
  editingOrderId = null;
  const nextInv = await callApi(window.api.order.peekNextInvoice());
  document.getElementById('ordInvoiceNo').value = nextInv || 'ORD-101';
  document.getElementById('ordDate').value = todayStr();
  ['ordCustName', 'ordCustMobile', 'ordCustAddress', 'ordDesc', 'ordEstWeight', 'ordEstMaking', 'ordExpectedDate', 'ordNote'].forEach((id) => (document.getElementById(id).value = ''));
  calcOrderEstimateLocal();
  document.getElementById('ordPreviewBox').style.display = 'none';
  document.getElementById('ordTakeAdvanceNow').checked = false;
  document.getElementById('ordAdvanceSection').style.display = 'none';
  document.getElementById('ordBookingType').value = 'rate_locked';
  document.getElementById('ordLockedRateField').style.display = '';
  document.getElementById('ordLockedRate').value = cachedRates.gold || '';
  ['ordAdvanceAmount', 'ordAdvanceGoldGross', 'ordAdvanceGoldPurity'].forEach((id) => (document.getElementById(id).value = ''));
  document.querySelectorAll('#orderForm .titlecase-in').forEach(attachTitleCase);
  attachCustomerAutocomplete(document.getElementById('ordCustName'), document.getElementById('ordCustNameAcList'), document.getElementById('ordCustName'), document.getElementById('ordCustMobile'), document.getElementById('ordCustAddress'));
  attachCustomerAutocomplete(document.getElementById('ordCustMobile'), document.getElementById('ordCustMobileAcList'), document.getElementById('ordCustName'), document.getElementById('ordCustMobile'), document.getElementById('ordCustAddress'));
}
/** Estimation stage has no rate yet (requirement #2) — only the making
 *  charge is a firm number this early; weight is recorded for reference. */
function calcOrderEstimateLocal() {
  const making = parseFloat(document.getElementById('ordEstMaking').value) || 0;
  document.getElementById('ordEstValueDisp').textContent = fmtMoney(making);
  return making;
}
function buildOrderHtml(rec, opts) {
  opts = opts || {};
  const template = opts.template || cachedShopConfig?.defaultTemplate || 'classic-7x8';
  const showQr = opts.showQr !== false;
  const shop = cachedShopConfig || {};
  const stage = rec.stage || 'estimation';

  let stageBlock;
  if (stage === 'completed') {
    const totalPaid = (rec.payments || []).reduce((s, p) => s + p.amount, 0);
    const goldApplied = (rec.metalAdvances || []).reduce((s, m) => s + m.fineWeight, 0);
    stageBlock = `
      <div style="font-size:11px;">${currentLang === 'hi' ? 'अंतिम वज़न' : 'Final Weight'}: ${rec.finalWeight}g &nbsp; ${currentLang === 'hi' ? 'दर' : 'Rate'}: ${fmtMoney(rec.finalRate)}/g</div>
      <div class="bp-totals">
        <div><span>${currentLang === 'hi' ? 'कुल राशि' : 'Total Value'}</span><span>${fmtMoney(rec.finalTotalValue)}</span></div>
        <div><span>${currentLang === 'hi' ? 'भुगतान प्राप्त' : 'Paid'}</span><span>${fmtMoney(totalPaid)}</span></div>
        ${goldApplied ? `<div><span>${currentLang === 'hi' ? 'Gold लगाया गया' : 'Gold Applied'}</span><span>${goldApplied.toFixed(3)}g</span></div>` : ''}
        <div class="g"><span>${t('remaining_due_label')}</span><span>${fmtMoney(rec.finalTotalValue - totalPaid - goldApplied * rec.finalRate)}</span></div>
      </div>`;
  } else if (stage === 'booked') {
    const totalPaid = (rec.payments || []).reduce((s, p) => s + p.amount, 0);
    stageBlock = `
      <div style="font-size:11px;">${rec.bookingType === 'rate_locked' ? (currentLang === 'hi' ? 'दर तय (Rate Locked)' : 'Rate Locked') + ': ' + fmtMoney(rec.lockedRate) + '/g' : (currentLang === 'hi' ? 'Open Rate (delivery के दिन की दर लागू)' : 'Open Rate (delivery-day rate applies)')}</div>
      <div class="bp-totals">
        <div><span>${currentLang === 'hi' ? 'अनुमानित मूल्य' : 'Estimated Value'}</span><span>${fmtMoney(rec.estimatedValue)}</span></div>
        <div class="g"><span>${currentLang === 'hi' ? 'Advance प्राप्त' : 'Advance Received'}</span><span>${fmtMoney(totalPaid)}</span></div>
      </div>`;
  } else {
    stageBlock = `<div style="font-size:11px;">${currentLang === 'hi' ? 'अनुमानित वज़न' : 'Est. Weight'}: ${rec.estWeight}g &nbsp; ${currentLang === 'hi' ? 'अनुमानित Making' : 'Est. Making'}: ${fmtMoney(rec.estMakingCharge)}</div>
    ${rec.expectedDate ? `<div style="font-size:11px;">${t('expected_by_col')}: ${rec.expectedDate}</div>` : ''}`;
  }

  return `<div class="bill-print template-${template}"><div class="copy-banner">__COPY_LABEL__</div>
    <div class="bp-header"><div class="shopname">${escapeHtml(shop.shopName || '')}</div><div class="addr">${escapeHtml(shop.address || '')}</div><div style="font-size:12px;font-weight:700;">${stage === 'completed' ? (currentLang === 'hi' ? 'FINAL BILL (ORDER)' : 'FINAL BILL (ORDER)') : 'ORDER RECEIPT'} — ${stage.toUpperCase()}</div></div>
    <div class="bp-meta"><span>${t('invoice_no_label')}: <b>${escapeHtml(rec.invoiceNo)}</b></span><span>${t('date_label')}: <b>${rec.date}</b></span></div>
    <div style="font-size:11px;">${t('cust_name_label')}: ${escapeHtml(rec.custName)} ${rec.custMobile ? ' | Mob: ' + escapeHtml(rec.custMobile) : ''}</div>
    ${rec.custAddress ? `<div style="font-size:11px;">${t('cust_address_label')}: ${escapeHtml(rec.custAddress)}</div>` : ''}
    <div style="font-size:11px;margin-top:6px;">${currentLang === 'hi' ? 'Order' : 'Order'}: ${escapeHtml(rec.orderDesc)}</div>
    ${stageBlock}
    ${rec.estNote || rec.note ? `<div style="font-size:11px;">Note: ${escapeHtml(rec.estNote || rec.note || '')}</div>` : ''}
    <div class="bp-foot"><div class="sign-line">${currentLang === 'hi' ? 'ग्राहक हस्ताक्षर' : 'Customer Signature'}</div>${showQr ? qrInlineHtmlPlaceholder(opts.qrAmount) : ''}<div style="text-align:right;">For: ${escapeHtml(shop.shopName || '').toUpperCase()}<div class="sign-line"></div></div></div>
  </div>`;
}
const saveOrderForm = guardedSave(async function saveOrderForm(copies) {
  if (!document.getElementById('ordDesc').value.trim()) { toast(currentLang === 'hi' ? 'Order Description ज़रूरी है' : 'Order description is required', true); return; }
  const payload = {
    _id: editingOrderId || undefined,
    date: document.getElementById('ordDate').value,
    custName: document.getElementById('ordCustName').value,
    custMobile: document.getElementById('ordCustMobile').value,
    custAddress: document.getElementById('ordCustAddress').value,
    orderDesc: document.getElementById('ordDesc').value,
    estWeight: parseFloat(document.getElementById('ordEstWeight').value) || 0,
    estMakingCharge: parseFloat(document.getElementById('ordEstMaking').value) || 0,
    estimatedValue: calcOrderEstimateLocal(),
    expectedDate: document.getElementById('ordExpectedDate').value,
    estNote: document.getElementById('ordNote').value
  };
  let saved = await callApi(window.api.order.saveEstimation(payload), 'Save failed');
  if (!saved) return;

  // "Customer is paying advance / giving gold now" (requirement: allow both
  // in one step at order time, not a separate later visit) — chains
  // straight into bookOrder() on the same document/invoice number right
  // after saveEstimation() succeeds.
  if (document.getElementById('ordTakeAdvanceNow').checked) {
    const bookingType = document.getElementById('ordBookingType').value;
    const lockedRate = parseFloat(document.getElementById('ordLockedRate').value) || 0;
    const refRate = bookingType === 'rate_locked' ? lockedRate : (cachedRates.gold || 0);
    const estimatedValue = Math.round(((payload.estWeight * refRate) + payload.estMakingCharge) * 100) / 100;
    const advAmount = parseFloat(document.getElementById('ordAdvanceAmount').value) || 0;
    const advMode = document.getElementById('ordAdvanceMode').value;
    const goldGross = parseFloat(document.getElementById('ordAdvanceGoldGross').value) || 0;
    const goldPurity = parseFloat(document.getElementById('ordAdvanceGoldPurity').value) || 0;
    const booked = await callApi(window.api.order.bookOrder(saved._id, {
      bookingType, lockedRate, estimatedValue, bookingDate: payload.date,
      initialPayment: advAmount > 0 ? { date: payload.date, amount: advAmount, mode: advMode } : null,
      metalAdvances: goldGross > 0 ? [{ date: payload.date, grossWeight: goldGross, purityPercent: goldPurity }] : []
    }), currentLang === 'hi' ? 'Booking नहीं हो पाई — Order estimation के रूप में saved है' : 'Booking failed — order saved as estimation');
    if (booked) saved = booked;
  }

  const pdfResult = await callApi(window.api.order.generatePdf(saved._id));
  if (!pdfResult) toast(currentLang === 'hi' ? 'PDF save नहीं हो पाई' : 'PDF could not be saved', true);
  if (copies) {
    await printHtml(null, copies, `Order-${saved.invoiceNo}`, null, {
      recordType: 'order', record: saved, buildFn: buildOrderHtml, opts: { showQr: false }
    });
  }
  toast(currentLang === 'hi' ? 'Order save हो गया' : 'Order saved');
  showOtherForm(null);
  if (typeof refreshSavedRecords === 'function') refreshSavedRecords();
});
/** Shared by the Preview panel and the Ctrl+P shortcut (see app.js). */
function getOrderFormRecord() {
  return {
    invoiceNo: document.getElementById('ordInvoiceNo').value, date: document.getElementById('ordDate').value,
    custName: document.getElementById('ordCustName').value, custMobile: document.getElementById('ordCustMobile').value,
    custAddress: document.getElementById('ordCustAddress').value, orderDesc: document.getElementById('ordDesc').value,
    stage: 'estimation', estWeight: parseFloat(document.getElementById('ordEstWeight').value) || 0,
    estMakingCharge: parseFloat(document.getElementById('ordEstMaking').value) || 0,
    expectedDate: document.getElementById('ordExpectedDate').value, estNote: document.getElementById('ordNote').value
  };
}
function showOrderPreview() {
  const rec = getOrderFormRecord();
  const box = document.getElementById('ordPreviewBox');
  box.innerHTML = `<h3>${t('preview_btn')}</h3>` + buildOrderHtml(rec, { showQr: false }).replace('__COPY_LABEL__', 'PREVIEW');
  box.style.display = 'block';
}

/* ===================== OLD SALE RECEIPT ===================== */
let osrRowCounter = 0;
let editingOsrId = null;
async function resetOsrForm() {
  editingOsrId = null;
  const nextInv = await callApi(window.api.oldsale.peekNextInvoice());
  document.getElementById('osrInvoiceNo').value = nextInv || 'OSR-101';
  document.getElementById('osrDate').value = todayStr();
  ['osrCustName', 'osrCustMobile', 'osrCustAddress', 'osrIdProof'].forEach((id) => (document.getElementById(id).value = ''));
  document.getElementById('osrRows').innerHTML = '';
  document.getElementById('osrSignedAck').checked = false;
  osrRowCounter = 0;
  addOsrRow(); addOsrRow();
  const declText = await callApi(window.api.oldsale.getDeclarationText(currentLang));
  document.getElementById('osrDeclarationText').textContent = declText || '';
  calcOsrTotal();
  document.getElementById('osrPreviewBox').style.display = 'none';
  document.querySelectorAll('#oldsaleForm .titlecase-in').forEach(attachTitleCase);
  attachCustomerAutocomplete(document.getElementById('osrCustName'), document.getElementById('osrCustNameAcList'), document.getElementById('osrCustName'), document.getElementById('osrCustMobile'), document.getElementById('osrCustAddress'));
  attachCustomerAutocomplete(document.getElementById('osrCustMobile'), document.getElementById('osrCustMobileAcList'), document.getElementById('osrCustName'), document.getElementById('osrCustMobile'), document.getElementById('osrCustAddress'));
}
function addOsrRow(data) {
  osrRowCounter++;
  const id = 'osr' + osrRowCounter + '_' + Date.now();
  const tbody = document.getElementById('osrRows');
  const tr = document.createElement('tr');
  tr.id = id;
  tr.innerHTML = `<td><input type="text" class="osrdesc-in" value="${data && data.desc ? escapeHtml(data.desc) : ''}"></td><td><input type="number" class="osrwt-in" step="0.001" value="${data && data.weight ? data.weight : ''}"></td><td><input type="number" class="osramt-in" step="0.01" value="${data && data.amount ? data.amount : ''}" oninput="calcOsrTotal()"></td><td><button type="button" class="rm-row-btn" onclick="removeOsrRow('${id}')">X</button></td>`;
  tbody.appendChild(tr);
  attachTitleCase(tr.querySelector('.osrdesc-in'));
  calcOsrTotal();
}
function removeOsrRow(id) { document.getElementById(id)?.remove(); calcOsrTotal(); }
function calcOsrTotal() {
  let total = 0;
  document.querySelectorAll('#osrRows tr').forEach((tr) => { total += parseFloat(tr.querySelector('.osramt-in').value) || 0; });
  document.getElementById('osrTotalDisp').textContent = fmtMoney(total);
  return total;
}
function buildOsrHtml(rec, opts) {
  opts = opts || {};
  const template = opts.template || cachedShopConfig?.defaultTemplate || 'classic-7x8';
  const shop = cachedShopConfig || {};
  return `<div class="bill-print template-${template}"><div class="copy-banner">__COPY_LABEL__</div>
    <div class="bp-header"><div class="shopname">${escapeHtml(shop.shopName || '')}</div><div class="addr">${escapeHtml(shop.address || '')}</div><div style="font-size:12px;font-weight:700;">OLD SALE RECEIPT</div></div>
    <div class="bp-meta"><span>${t('invoice_no_label')}: <b>${escapeHtml(rec.invoiceNo)}</b></span><span>${t('date_label')}: <b>${rec.date}</b></span></div>
    <div style="font-size:11px;">${t('cust_name_label')}: ${escapeHtml(rec.custName)} ${rec.custMobile ? ' | Mob: ' + escapeHtml(rec.custMobile) : ''}</div>
    ${rec.custAddress ? `<div style="font-size:11px;">${t('cust_address_label')}: ${escapeHtml(rec.custAddress)}</div>` : ''}
    ${rec.idProof ? `<div style="font-size:11px;">ID Proof: ${escapeHtml(rec.idProof)}</div>` : ''}
    <table><thead><tr><th>${t('th_description')}</th><th>${t('th_weight')}</th><th>${t('th_amount')}</th></tr></thead><tbody>${(rec.items || []).map((it) => `<tr><td style="text-align:left;">${escapeHtml(it.desc)}</td><td>${it.weight}</td><td>${fmtMoney(it.amount)}</td></tr>`).join('')}</tbody></table>
    <div class="bp-totals"><div class="g"><span>Total Amount</span><span>${fmtMoney(rec.totalAmount)}</span></div></div>
    <div class="declaration-text">${escapeHtml(rec.declarationText || '')}</div>
    <div class="bp-foot"><div class="sign-line">${currentLang === 'hi' ? 'विक्रेता हस्ताक्षर' : 'Seller Signature'}</div><div style="text-align:right;">For: ${escapeHtml(shop.shopName || '').toUpperCase()}<div class="sign-line"></div></div></div>
  </div>`;
}
const saveOsrForm = guardedSave(async function saveOsrForm(copies) {
  const items = [];
  document.querySelectorAll('#osrRows tr').forEach((tr) => items.push({ desc: tr.querySelector('.osrdesc-in').value, weight: parseFloat(tr.querySelector('.osrwt-in').value) || 0, amount: parseFloat(tr.querySelector('.osramt-in').value) || 0 }));
  if (!items.some((it) => it.desc.trim() || it.amount > 0)) { toast(currentLang === 'hi' ? 'कम से कम एक item ज़रूरी है' : 'At least one item is required', true); return; }
  const payload = {
    _id: editingOsrId || undefined,
    invoiceNo: document.getElementById('osrInvoiceNo').value,
    date: document.getElementById('osrDate').value,
    custName: document.getElementById('osrCustName').value,
    custMobile: document.getElementById('osrCustMobile').value,
    custAddress: document.getElementById('osrCustAddress').value,
    idProof: document.getElementById('osrIdProof').value,
    items,
    signedAck: document.getElementById('osrSignedAck').checked
  };
  const saved = await callApi(window.api.oldsale.save(payload, currentLang), 'Save failed');
  if (!saved) return;
  const pdfResult = await callApi(window.api.oldsale.generatePdf(saved._id));
  if (!pdfResult) toast(currentLang === 'hi' ? 'PDF save नहीं हो पाई' : 'PDF could not be saved', true);
  if (copies) {
    await printHtml(null, copies, `OldSale-${saved.invoiceNo}`, null, {
      recordType: 'oldsale', record: saved, buildFn: buildOsrHtml, opts: {}
    });
  }
  toast(currentLang === 'hi' ? 'Old Sale Receipt save हो गई' : 'Old Sale receipt saved');
  showOtherForm(null);
  if (typeof refreshSavedRecords === 'function') refreshSavedRecords();
});
/** Shared by the Preview panel and the Ctrl+P shortcut (see app.js). */
function getOsrFormRecord() {
  const items = [];
  document.querySelectorAll('#osrRows tr').forEach((tr) => items.push({ desc: tr.querySelector('.osrdesc-in').value, weight: parseFloat(tr.querySelector('.osrwt-in').value) || 0, amount: parseFloat(tr.querySelector('.osramt-in').value) || 0 }));
  return { invoiceNo: document.getElementById('osrInvoiceNo').value, date: document.getElementById('osrDate').value, custName: document.getElementById('osrCustName').value, custMobile: document.getElementById('osrCustMobile').value, custAddress: document.getElementById('osrCustAddress').value, idProof: document.getElementById('osrIdProof').value, items, totalAmount: calcOsrTotal(), declarationText: document.getElementById('osrDeclarationText').textContent };
}
function showOsrPreview() {
  const rec = getOsrFormRecord();
  const box = document.getElementById('osrPreviewBox');
  box.innerHTML = `<h3>${t('preview_btn')}</h3>` + buildOsrHtml(rec).replace('__COPY_LABEL__', 'PREVIEW');
  box.style.display = 'block';
}

/* ===================== JOB CARD ===================== */
let editingJobId = null;
async function resetJobForm() {
  editingJobId = null;
  const nextInv = await callApi(window.api.jobcard.peekNextInvoice());
  document.getElementById('jobInvoiceNo').value = nextInv || 'JOB-101';
  document.getElementById('jobDateReceived').value = todayStr();
  document.getElementById('jobDateExpected').value = '';
  document.getElementById('jobStatus').value = 'pending';
  ['jobCustName', 'jobCustMobile', 'jobItemDesc', 'jobCharge', 'jobNote'].forEach((id) => (document.getElementById(id).value = ''));
  document.getElementById('jobPreviewBox').style.display = 'none';
  document.getElementById('jobQrInclude').checked = true;
  document.getElementById('jobQrAmount').value = '';
  document.querySelectorAll('#jobcardForm .titlecase-in').forEach(attachTitleCase);
  attachCustomerAutocomplete(document.getElementById('jobCustName'), document.getElementById('jobCustNameAcList'), document.getElementById('jobCustName'), document.getElementById('jobCustMobile'), null);
  attachCustomerAutocomplete(document.getElementById('jobCustMobile'), document.getElementById('jobCustMobileAcList'), document.getElementById('jobCustName'), document.getElementById('jobCustMobile'), null);
}
function buildJobHtml(rec, opts) {
  opts = opts || {};
  const template = opts.template || cachedShopConfig?.defaultTemplate || 'classic-7x8';
  const showQr = opts.showQr !== false;
  const shop = cachedShopConfig || {};
  return `<div class="bill-print template-${template}"><div class="copy-banner">__COPY_LABEL__</div>
    <div class="bp-header"><div class="shopname">${escapeHtml(shop.shopName || '')}</div><div class="addr">${escapeHtml(shop.address || '')}</div><div style="font-size:12px;font-weight:700;">JOB CARD</div></div>
    <div class="bp-meta"><span>${t('invoice_no_label')}: <b>${escapeHtml(rec.invoiceNo)}</b></span><span>Status: <b>${(rec.status || '').toUpperCase()}</b></span></div>
    <div style="font-size:11px;">Received: ${rec.dateReceived} ${rec.dateExpected ? ' | Expected: ' + rec.dateExpected : ''}</div>
    <div style="font-size:11px;">${t('cust_name_label')}: ${escapeHtml(rec.custName)} ${rec.custMobile ? ' | Mob: ' + escapeHtml(rec.custMobile) : ''}</div>
    <div style="font-size:11px;margin-top:6px;">Item: ${escapeHtml(rec.itemDesc)}</div>
    ${rec.charge ? `<div style="font-size:11px;">Expected Charge: ${fmtMoney(rec.charge)}</div>` : ''}
    ${rec.note ? `<div style="font-size:11px;">Note: ${escapeHtml(rec.note)}</div>` : ''}
    <div class="bp-foot"><div class="sign-line">${currentLang === 'hi' ? 'ग्राहक हस्ताक्षर' : 'Customer Signature'}</div>${(showQr && rec.charge > 0) ? qrInlineHtmlPlaceholder(opts.qrAmount) : '<div></div>'}<div style="text-align:right;">For: ${escapeHtml(shop.shopName || '').toUpperCase()}<div class="sign-line"></div></div></div>
  </div>`;
}
const saveJobForm = guardedSave(async function saveJobForm(copies) {
  if (!document.getElementById('jobItemDesc').value.trim()) { toast(currentLang === 'hi' ? 'Item Description ज़रूरी है' : 'Item description is required', true); return; }
  const payload = {
    _id: editingJobId || undefined,
    invoiceNo: document.getElementById('jobInvoiceNo').value,
    dateReceived: document.getElementById('jobDateReceived').value,
    dateExpected: document.getElementById('jobDateExpected').value,
    status: document.getElementById('jobStatus').value,
    custName: document.getElementById('jobCustName').value,
    custMobile: document.getElementById('jobCustMobile').value,
    itemDesc: document.getElementById('jobItemDesc').value,
    charge: parseFloat(document.getElementById('jobCharge').value) || 0,
    note: document.getElementById('jobNote').value
  };
  const saved = await callApi(window.api.jobcard.save(payload), 'Save failed');
  if (!saved) return;
  const pdfResult = await callApi(window.api.jobcard.generatePdf(saved._id));
  if (!pdfResult) toast(currentLang === 'hi' ? 'PDF save नहीं हो पाई' : 'PDF could not be saved', true);
  if (copies) {
    await printHtml(null, copies, `JobCard-${saved.invoiceNo}`, null, {
      recordType: 'jobcard', record: saved, buildFn: buildJobHtml, opts: getQrOpts('jobQrInclude', 'jobQrAmount', saved.charge)
    });
  }
  toast(currentLang === 'hi' ? 'Job Card save हो गया' : 'Job card saved');
  showOtherForm(null);
  if (typeof refreshSavedRecords === 'function') refreshSavedRecords();
});
/** Shared by the Preview panel and the Ctrl+P shortcut (see app.js). */
function getJobFormRecord() {
  return { invoiceNo: document.getElementById('jobInvoiceNo').value, dateReceived: document.getElementById('jobDateReceived').value, dateExpected: document.getElementById('jobDateExpected').value, status: document.getElementById('jobStatus').value, custName: document.getElementById('jobCustName').value, custMobile: document.getElementById('jobCustMobile').value, itemDesc: document.getElementById('jobItemDesc').value, charge: parseFloat(document.getElementById('jobCharge').value) || 0, note: document.getElementById('jobNote').value };
}
function showJobPreview() {
  const rec = getJobFormRecord();
  const box = document.getElementById('jobPreviewBox');
  box.innerHTML = `<h3>${t('preview_btn')}</h3>` + buildJobHtml(rec).replace('__COPY_LABEL__', 'PREVIEW');
  box.style.display = 'block';
}
