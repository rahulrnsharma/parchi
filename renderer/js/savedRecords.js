/**
 * savedRecords.js — the "Saved Bills" tab. Two-column layout: a filterable
 * list of every record type (sale/advance/order/oldsale/jobcard) on the
 * left, and the selected record's full preview + actions (edit, reprint,
 * payments, delete) on the right. `slideIndex` is the selected record's
 * position in `filteredRecords` — kept as an index (not just the id) since
 * renderer/js/app.js's Ctrl+P handler already reads `filteredRecords[slideIndex]`
 * directly for "print whatever's on screen".
 */
let filteredRecords = [];
let slideIndex = 0;

function recordSortKey(r) {
  const n = parseInt(String(r.invoiceNo || '').replace(/[^0-9]/g, ''), 10);
  return isNaN(n) ? 0 : n;
}

async function runSearch() {
  const inv = document.getElementById('searchInvoice').value.trim();
  const name = document.getElementById('searchName').value.trim();
  const date = document.getElementById('searchDate').value;
  const type = document.getElementById('searchRecordType').value;
  const status = document.getElementById('searchStatus').value;

  const filters = {};
  if (inv) filters.invoiceNo = inv;
  if (name) filters.custName = name;
  if (date) filters.date = date;

  // Remember what was selected so re-running the search (including after an
  // action like adding a payment or deleting a different record) doesn't
  // silently jump the preview back to the first result.
  const previousSelectedId = filteredRecords[slideIndex]?._id;

  let all = [];
  const wantSale = type === 'all' || type === 'estimation' || type === 'gst';
  const wantAdv = type === 'all' || type === 'advance';
  const wantOrder = type === 'all' || type === 'order';
  const wantOsr = type === 'all' || type === 'oldsale';
  const wantJob = type === 'all' || type === 'jobcard';

  if (wantSale) {
    const saleFilters = { ...filters };
    if (type === 'estimation' || type === 'gst') saleFilters.mode = type;
    if (status !== 'all') saleFilters.status = status;
    const sale = (await callApi(window.api.sale.list(saleFilters))) || [];
    all = all.concat(sale.map((r) => ({ ...r, recordType: 'sale' })));
  } else if (status !== 'all') {
    // Status filter only applies to sale bills — other types are excluded when a status is chosen.
    filteredRecords = [];
    slideIndex = 0;
    renderRecordsList();
    renderPreviewPane();
    return;
  }
  if (wantAdv && status === 'all') all = all.concat(((await callApi(window.api.advance.list(filters))) || []).map((r) => ({ ...r, recordType: 'advance' })));
  if (wantOrder && status === 'all') all = all.concat(((await callApi(window.api.order.list(filters))) || []).map((r) => ({ ...r, recordType: 'order' })));
  if (wantOsr && status === 'all') all = all.concat(((await callApi(window.api.oldsale.list(filters))) || []).map((r) => ({ ...r, recordType: 'oldsale' })));
  if (wantJob && status === 'all') all = all.concat(((await callApi(window.api.jobcard.list(filters))) || []).map((r) => ({ ...r, recordType: 'jobcard' })));

  all.sort((a, b) => {
    const ka = recordSortKey(a), kb = recordSortKey(b);
    if (ka !== kb) return kb - ka;
    return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
  });

  filteredRecords = all;
  const preservedIndex = previousSelectedId ? filteredRecords.findIndex((r) => r._id === previousSelectedId) : -1;
  slideIndex = preservedIndex >= 0 ? preservedIndex : 0;
  renderRecordsList();
  renderPreviewPane();
  await saveUiFilters();
}
function clearSearch() {
  document.getElementById('searchInvoice').value = '';
  document.getElementById('searchName').value = '';
  document.getElementById('searchDate').value = '';
  document.getElementById('searchRecordType').value = 'all';
  document.getElementById('searchStatus').value = 'all';
  runSearch();
}
function selectSavedRecord(i) {
  slideIndex = i;
  renderRecordsList();
  renderPreviewPane();
}
function computeStatusForSale(r) {
  const totalPaid = (r.payments || []).reduce((s, p) => s + p.amount, 0);
  return computeStatus(r.grandTotal, totalPaid);
}

/* ---- Left column: the filtered list ---- */
function savedRecordTypeLabel(r) {
  if (r.recordType === 'sale') return r.mode === 'gst' ? 'GST' : 'Estimation';
  return { advance: 'Advance', order: 'Order', oldsale: 'Old Sale', jobcard: 'Job Card' }[r.recordType] || r.recordType;
}
function savedRecordAmount(r) {
  if (r.recordType === 'sale') return r.grandTotal;
  if (r.recordType === 'advance') return (r.payments || []).reduce((s, p) => s + p.amount, 0);
  if (r.recordType === 'order') return r.stage === 'completed' ? r.finalTotalValue : r.estimatedValue;
  if (r.recordType === 'oldsale') return r.totalAmount;
  if (r.recordType === 'jobcard') return r.charge;
  return 0;
}
function savedRecordStatusHtml(r) {
  if (r.recordType === 'sale') return statusBadgeHtml(computeStatusForSale(r));
  if (r.recordType === 'jobcard') return `<span class="job-status ${r.status}">${r.status}</span>`;
  if (r.recordType === 'order') return `<span class="job-status ${r.stage === 'completed' ? 'delivered' : r.stage === 'booked' ? 'ready' : 'pending'}">${r.stage}</span>`;
  return '-';
}
function savedRecordDate(r) {
  return r.recordType === 'jobcard' ? r.dateReceived : r.date;
}
function savedListRowHtml(r, i) {
  return `<tr class="${i === slideIndex ? 'saved-row-active' : ''}" onclick="selectSavedRecord(${i})">
    <td>${escapeHtml(r.invoiceNo)}</td>
    <td>${savedRecordDate(r)}</td>
    <td style="text-align:left;">${escapeHtml(r.custName || '')}</td>
    <td>${savedRecordTypeLabel(r)}</td>
    <td>${fmtMoney(savedRecordAmount(r))}</td>
    <td>${savedRecordStatusHtml(r)}</td>
  </tr>`;
}
function renderRecordsList() {
  document.getElementById('savedListCount').textContent = `${filteredRecords.length} ${currentLang === 'hi' ? 'रिकॉर्ड' : 'record(s)'}`;
  const area = document.getElementById('savedRecordsListArea');
  if (!filteredRecords.length) { area.innerHTML = `<div class="empty-note">${t('no_bills_saved')}</div>`; return; }
  area.innerHTML = `<table class="data-table"><thead><tr>
      <th>Invoice</th><th>Date</th><th>Customer</th><th>Type</th><th>Amount</th><th>Status</th>
    </tr></thead><tbody>${filteredRecords.map(savedListRowHtml).join('')}</tbody></table>`;
}

/* ---- Right column: the selected record's full preview + actions ---- */
function renderPreviewPane() {
  const area = document.getElementById('slideArea');
  if (!filteredRecords.length) { area.innerHTML = `<div class="empty-note">${t('no_bills_saved')}</div>`; return; }
  const r = filteredRecords[slideIndex];
  let bodyHtml = '', actionsHtml = '', dueBoxHtml = '';

  const printChoiceHtml = (jsCallbackName) => `
    <button type="button" class="btn btn-outline btn-sm" onclick="${jsCallbackName}(1)">${t('print_1_btn')}</button>`;

  if (r.recordType === 'sale') {
    bodyHtml = buildSaleBillHtml(r).replace('__COPY_LABEL__', 'VIEW');
    actionsHtml = `
      <button type="button" class="btn btn-outline btn-sm" onclick="editSavedSale('${r._id}')">${currentLang === 'hi' ? 'Edit' : 'Edit'}</button>
      ${printChoiceHtml('reprintSale')}
      <button type="button" class="btn btn-outline btn-sm" onclick="printFullPaymentHistory('${r._id}')">${currentLang === 'hi' ? 'Full Payment Receipt' : 'Full Payment Receipt'}</button>
      <button type="button" class="btn btn-gold btn-sm" onclick="markSavedFullyPaid('${r._id}')">${t('fully_paid_now_btn')}</button>
      <button type="button" class="btn btn-danger btn-sm" onclick="deleteRecord('sale','${r._id}')">${currentLang === 'hi' ? 'Delete' : 'Delete'}</button>`;
    window._reprintTargetId = r._id;
    if (r.isDue || r.grandTotal < 0) {
      const status = computeStatusForSale(r);
      dueBoxHtml = `<div class="due-box">
        <b>${currentLang === 'hi' ? 'Payments' : 'Payments'}</b> ${statusBadgeHtml(status)}
        <div>${(r.payments || []).map((p) => `<div class="payment-row">${p.date} - ${fmtMoney(p.amount)}
          <button type="button" class="btn btn-outline btn-sm" onclick="printSinglePaymentReceipt('${r._id}','${p._id}')">${currentLang === 'hi' ? 'Receipt' : 'Receipt'}</button>
          <button type="button" class="rm-row-btn" onclick="removeSavedPayment('${r._id}','${p._id}')">X</button></div>`).join('') || `<div style="color:#888;font-size:12px;">${currentLang === 'hi' ? 'अभी तक कोई payment नहीं' : 'No payments yet'}</div>`}</div>
        <div class="payment-row"><input type="date" id="payDate_${r._id}"><input type="number" id="payAmt_${r._id}" placeholder="Amount" style="width:110px;">
          <button type="button" class="btn btn-outline btn-sm" onclick="addSavedPayment('${r._id}')">${t('add_payment_btn')}</button></div>
      </div>`;
    }
  } else if (r.recordType === 'advance') {
    bodyHtml = buildAdvanceHtml(r).replace('__COPY_LABEL__', 'VIEW');
    actionsHtml = `<button type="button" class="btn btn-outline btn-sm" onclick="editSavedAdvance('${r._id}')">Edit</button>${printChoiceHtml('reprintAdvance')}<button type="button" class="btn btn-danger btn-sm" onclick="deleteRecord('advance','${r._id}')">Delete</button>`;
    window._reprintTargetId = r._id;
  } else if (r.recordType === 'order') {
    bodyHtml = buildOrderHtml(r).replace('__COPY_LABEL__', 'VIEW');
    const editBtn = r.stage === 'estimation' ? `<button type="button" class="btn btn-outline btn-sm" onclick="editSavedOrder('${r._id}')">Edit</button>` : '';
    actionsHtml = `${editBtn}<button type="button" class="btn btn-outline btn-sm" onclick="openOrderLifecycleModal('${r._id}')">${currentLang === 'hi' ? 'Manage / Book / Complete' : 'Manage / Book / Complete'}</button>${printChoiceHtml('reprintOrder')}<button type="button" class="btn btn-danger btn-sm" onclick="deleteRecord('order','${r._id}')">Delete</button>`;
    window._reprintTargetId = r._id;
  } else if (r.recordType === 'oldsale') {
    bodyHtml = buildOsrHtml(r).replace('__COPY_LABEL__', 'VIEW');
    actionsHtml = `<button type="button" class="btn btn-outline btn-sm" onclick="editSavedOsr('${r._id}')">Edit</button>${printChoiceHtml('reprintOsr')}<button type="button" class="btn btn-danger btn-sm" onclick="deleteRecord('oldsale','${r._id}')">Delete</button>`;
    window._reprintTargetId = r._id;
  } else if (r.recordType === 'jobcard') {
    bodyHtml = buildJobHtml(r).replace('__COPY_LABEL__', 'VIEW');
    actionsHtml = `<button type="button" class="btn btn-outline btn-sm" onclick="editSavedJob('${r._id}')">Edit</button>${printChoiceHtml('reprintJob')}
      <select onchange="updateJobStatus('${r._id}', this.value)" style="padding:6px;border-radius:5px;">
        <option value="pending" ${r.status === 'pending' ? 'selected' : ''}>Pending</option>
        <option value="ready" ${r.status === 'ready' ? 'selected' : ''}>Ready</option>
        <option value="delivered" ${r.status === 'delivered' ? 'selected' : ''}>Delivered</option>
      </select>
      <button type="button" class="btn btn-danger btn-sm" onclick="deleteRecord('jobcard','${r._id}')">Delete</button>`;
    window._reprintTargetId = r._id;
  }

  area.innerHTML = `<div class="preview-scale-wrap" id="previewScaleWrap">${bodyHtml}</div><div class="slide-actions">${actionsHtml}</div>${dueBoxHtml}`;
  fitPreviewToColumn();
}

/**
 * Scales the bill preview down (never up) to fit the right column's actual
 * width, instead of letting it overflow into a horizontal scrollbar — a
 * bill-print block has a fixed physical width per its template (7in/5in,
 * see print.css) which can easily be wider than the preview column on a
 * narrower window. Only the preview is scaled; printing still uses the
 * original, unscaled HTML via printHtml(), so this is purely visual.
 */
function fitPreviewToColumn() {
  const wrap = document.getElementById('previewScaleWrap');
  const billEl = wrap?.querySelector('.bill-print, .slip-print');
  if (!wrap || !billEl) { if (wrap) wrap.style.height = ''; return; }

  // Reset before measuring — getBoundingClientRect() reports the POST-transform
  // size, so measuring without this would compound the previous scale in.
  billEl.style.transform = 'none';
  requestAnimationFrame(() => {
    const rect = billEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const availableWidth = wrap.clientWidth;
    const scale = availableWidth > 0 ? Math.min(1, availableWidth / rect.width) : 1;
    billEl.style.transformOrigin = 'top left';
    billEl.style.transform = `scale(${scale})`;
    wrap.style.height = (rect.height * scale) + 'px';
  });
}
window.addEventListener('resize', () => {
  if (document.getElementById('tab-saved')?.classList.contains('active')) fitPreviewToColumn();
});

/* ---- Reprint (fetches the fresh record, generates PDF again, then prints with chosen copy count) ---- */
async function reprintSale(copies) {
  const r = await callApi(window.api.sale.get(window._reprintTargetId));
  if (!r) return;
  await callApi(window.api.sale.generatePdf(r._id));
  await printHtml(null, copies, `${r.mode === 'gst' ? 'GST' : 'Estimation'}-${r.invoiceNo}`, null, {
    recordType: 'sale', record: r, buildFn: buildSaleBillHtml, opts: {}
  });
}
async function reprintAdvance(copies) {
  const r = await callApi(window.api.advance.get(window._reprintTargetId));
  if (!r) return;
  await callApi(window.api.advance.generatePdf(r._id));
  await printHtml(null, copies, `Advance-${r.invoiceNo}`, null, {
    recordType: 'advance', record: r, buildFn: buildAdvanceHtml, opts: {}
  });
}
async function reprintOrder(copies) {
  const r = await callApi(window.api.order.get(window._reprintTargetId));
  if (!r) return;
  await callApi(window.api.order.generatePdf(r._id));
  await printHtml(null, copies, `Order-${r.invoiceNo}`, null, {
    recordType: 'order', record: r, buildFn: buildOrderHtml, opts: {}
  });
}
async function reprintOsr(copies) {
  const r = await callApi(window.api.oldsale.get(window._reprintTargetId));
  if (!r) return;
  await callApi(window.api.oldsale.generatePdf(r._id));
  await printHtml(null, copies, `OldSale-${r.invoiceNo}`, null, {
    recordType: 'oldsale', record: r, buildFn: buildOsrHtml, opts: {}
  });
}
async function reprintJob(copies) {
  const r = await callApi(window.api.jobcard.get(window._reprintTargetId));
  if (!r) return;
  await callApi(window.api.jobcard.generatePdf(r._id));
  await printHtml(null, copies, `JobCard-${r.invoiceNo}`, null, {
    recordType: 'jobcard', record: r, buildFn: buildJobHtml, opts: {}
  });
}

/* ---- Payment management from Saved Bills ---- */
async function addSavedPayment(id) {
  const d = document.getElementById('payDate_' + id).value;
  const a = parseFloat(document.getElementById('payAmt_' + id).value);
  if (!d || !a || a <= 0) { toast(currentLang === 'hi' ? 'सही Date/Amount डालें' : 'Enter a valid date/amount', true); return; }
  const updated = await callApi(window.api.sale.addPayment(id, { date: d, amount: a }), currentLang === 'hi' ? 'Payment add नहीं हो पाई' : 'Could not add payment');
  if (updated) { toast(currentLang === 'hi' ? 'Payment जोड़ी गई' : 'Payment added'); runSearch(); }
}
async function markSavedFullyPaid(id) {
  const result = await callApi(window.api.sale.markFullyPaid(id), currentLang === 'hi' ? 'Already paid या error' : 'Already paid or error');
  if (result) { toast(currentLang === 'hi' ? 'पूरा Paid हो गया' : 'Marked fully paid'); runSearch(); }
}
async function removeSavedPayment(id, paymentId) {
  const updated = await callApi(window.api.sale.removePayment(id, paymentId));
  if (updated) { toast(currentLang === 'hi' ? 'Payment हटाई गई' : 'Payment removed'); runSearch(); }
}
async function printFullPaymentHistory(id) {
  const result = await callApi(window.api.sale.generatePaymentPdf(id, 'full'));
  if (!result) return;
  const bill = await callApi(window.api.sale.get(id));
  const shop = cachedShopConfig || {};
  const html = `<div class="slip-print"><div class="copy-banner">__COPY_LABEL__</div>
    <div style="text-align:center;font-weight:700;">${escapeHtml(shop.shopName || '')} — Full Payment History</div>
    <div style="display:flex;justify-content:space-between;margin:6px 0;"><span>Invoice: <b>${escapeHtml(bill.invoiceNo)}</b></span><span>Customer: <b>${escapeHtml(bill.custName)}</b></span></div>
    <table><thead><tr><th>#</th><th>Date</th><th>Received</th><th>Balance</th></tr></thead><tbody>${result.payRows.map((p, i) => `<tr><td>${i + 1}</td><td>${p.date}</td><td>${fmtMoney(p.amount)}</td><td>${fmtMoney(p.balance)}</td></tr>`).join('')}</tbody></table>
  </div>`;
  await printHtml(html, 2, `PaymentHistory-${bill.invoiceNo}`);
}
async function printSinglePaymentReceipt(id, paymentId) {
  const bill = await callApi(window.api.sale.get(id));
  if (!bill) return;
  let bal = bill.grandTotal;
  const rows = (bill.payments || []).map((p) => { bal -= p.amount; return { id: p._id, date: p.date, amount: p.amount, balance: bal }; });
  const row = rows.find((r) => r.id === paymentId);
  if (!row) return;
  const shop = cachedShopConfig || {};
  const html = `<div class="slip-print"><div class="copy-banner">__COPY_LABEL__</div>
    <div style="text-align:center;font-weight:700;">${escapeHtml(shop.shopName || '')} — Payment Receipt</div>
    <div style="display:flex;justify-content:space-between;margin:6px 0;"><span>Invoice: <b>${escapeHtml(bill.invoiceNo)}</b></span><span>Customer: <b>${escapeHtml(bill.custName)}</b></span></div>
    <div style="margin:8px 0;">Date: <b>${row.date}</b></div>
    <div style="margin:8px 0;font-size:16px;">Received: <b>${fmtMoney(row.amount)}</b></div>
    <div style="margin:8px 0;">Balance after this payment: <b>${fmtMoney(row.balance)}</b></div>
  </div>`;
  await printHtml(html, 2, `Payment-${bill.invoiceNo}-${row.date}`);
  await callApi(window.api.sale.generatePaymentPdf(id, 'single'));
}

/* ---- Job card status quick-update ---- */
async function updateJobStatus(id, status) {
  const updated = await callApi(window.api.jobcard.updateStatus(id, status));
  if (updated) { toast(currentLang === 'hi' ? 'Status update हुआ' : 'Status updated'); runSearch(); }
}

/* ---- Delete ---- */
async function deleteRecord(kind, id) {
  if (!confirm(currentLang === 'hi' ? 'क्या आप वाकई delete करना चाहते हैं?' : 'Are you sure you want to delete this?')) return;
  const map = { sale: window.api.sale, advance: window.api.advance, order: window.api.order, oldsale: window.api.oldsale, jobcard: window.api.jobcard };
  const result = await callApi(map[kind].delete(id));
  if (result !== null) { toast(currentLang === 'hi' ? 'Delete हो गया' : 'Deleted'); runSearch(); }
}

/* ---- Edit routing: load a saved record back into its form and jump to it ---- */
async function editSavedSale(id) {
  const r = await callApi(window.api.sale.get(id));
  if (!r) return;
  switchTab('newbill');
  editingSaleId = r._id;
  setMode(r.mode);
  document.getElementById('invoiceNo').value = r.invoiceNo;
  document.getElementById('billDate').value = r.date;
  document.getElementById('custName').value = r.custName || '';
  document.getElementById('custMobile').value = r.custMobile || '';
  document.getElementById('custAddress').value = r.custAddress || '';
  document.getElementById('buyerGstin').value = r.buyerGstin || '';
  document.getElementById('buyerPan').value = r.buyerPan || '';
  document.getElementById('showMakingBill').value = r.showMaking !== false ? 'yes' : 'no';
  document.getElementById('cgstPct').value = r.cgstPct || 1.5;
  document.getElementById('sgstPct').value = r.sgstPct || 1.5;
  document.getElementById('discountType').value = r.discountType || 'flat';
  document.getElementById('discountValue').value = r.discountValue || 0;
  document.getElementById('billRows').innerHTML = '';
  document.getElementById('exchangeRows').innerHTML = '';
  rowCounter = 0; exRowCounter = 0;
  r.rows.forEach((row) => addRow(row));
  while (document.querySelectorAll('#billRows tr').length < DEFAULT_ROWS) addRow();
  (r.oldExchange || []).forEach((e) => addExchangeRow(e));
  document.getElementById('isDue').checked = !!r.isDue;
  document.getElementById('dueDetails').style.display = r.isDue ? 'block' : 'none';
  document.getElementById('newPayDate').value = todayStr();
  document.getElementById('expectedPaymentDate').value = r.expectedPaymentDate || '';
  document.getElementById('expectedPaymentNote').value = r.expectedPaymentNote || '';
  const grandEl = document.getElementById('dispGrand');
  if (r.grandTotalLocked) { grandEl.readOnly = false; grandEl.dataset.locked = '1'; grandEl.classList.add('unlocked'); grandEl.value = r.grandTotal.toFixed(2); }
  else { grandEl.readOnly = true; grandEl.dataset.locked = ''; grandEl.classList.remove('unlocked'); }
  newBillPayments = (r.payments || []).map((p) => ({ date: p.date, amount: p.amount }));
  renderPaymentsNew();
  document.getElementById('saleQrInclude').checked = true;
  document.getElementById('saleQrAmount').value = '';
  calcTotals();
}
async function editSavedAdvance(id) {
  const r = await callApi(window.api.advance.get(id));
  if (!r) return;
  switchTab('other'); showOtherForm('advance');
  editingAdvanceId = r._id;
  document.getElementById('advInvoiceNo').value = r.invoiceNo;
  document.getElementById('advDate').value = r.date;
  document.getElementById('advCustName').value = r.custName || '';
  document.getElementById('advCustMobile').value = r.custMobile || '';
  document.getElementById('advCustAddress').value = r.custAddress || '';
  document.getElementById('advItemDesc').value = r.itemDesc || '';
  document.getElementById('advNote').value = r.note || '';
  advPayments = (r.payments || []).map((p) => ({ date: p.date, amount: p.amount }));
  renderAdvPayments();
}
/** Only reachable while the order is still in the 'estimation' stage (see
 *  the Edit button's condition above) — saveEstimation() on the backend
 *  refuses to touch a booked/completed order, since those are managed
 *  through openOrderLifecycleModal() instead. */
async function editSavedOrder(id) {
  const r = await callApi(window.api.order.get(id));
  if (!r) return;
  switchTab('other'); showOtherForm('order');
  editingOrderId = r._id;
  document.getElementById('ordInvoiceNo').value = r.invoiceNo;
  document.getElementById('ordDate').value = r.date;
  document.getElementById('ordCustName').value = r.custName || '';
  document.getElementById('ordCustMobile').value = r.custMobile || '';
  document.getElementById('ordCustAddress').value = r.custAddress || '';
  document.getElementById('ordDesc').value = r.orderDesc || '';
  document.getElementById('ordEstWeight').value = r.estWeight || '';
  document.getElementById('ordEstMaking').value = r.estMakingCharge || '';
  document.getElementById('ordExpectedDate').value = r.expectedDate || '';
  document.getElementById('ordNote').value = r.estNote || '';
  calcOrderEstimateLocal();
}
async function editSavedOsr(id) {
  const r = await callApi(window.api.oldsale.get(id));
  if (!r) return;
  switchTab('other'); showOtherForm('oldsale');
  editingOsrId = r._id;
  document.getElementById('osrInvoiceNo').value = r.invoiceNo;
  document.getElementById('osrDate').value = r.date;
  document.getElementById('osrCustName').value = r.custName || '';
  document.getElementById('osrCustMobile').value = r.custMobile || '';
  document.getElementById('osrCustAddress').value = r.custAddress || '';
  document.getElementById('osrIdProof').value = r.idProof || '';
  document.getElementById('osrRows').innerHTML = '';
  osrRowCounter = 0;
  (r.items || []).forEach((it) => addOsrRow(it));
  document.getElementById('osrSignedAck').checked = !!r.signedAck;
  document.getElementById('osrDeclarationText').textContent = r.declarationText || '';
  calcOsrTotal();
}
async function editSavedJob(id) {
  const r = await callApi(window.api.jobcard.get(id));
  if (!r) return;
  switchTab('other'); showOtherForm('jobcard');
  editingJobId = r._id;
  document.getElementById('jobInvoiceNo').value = r.invoiceNo;
  document.getElementById('jobDateReceived').value = r.dateReceived;
  document.getElementById('jobDateExpected').value = r.dateExpected || '';
  document.getElementById('jobStatus').value = r.status || 'pending';
  document.getElementById('jobCustName').value = r.custName || '';
  document.getElementById('jobCustMobile').value = r.custMobile || '';
  document.getElementById('jobItemDesc').value = r.itemDesc || '';
  document.getElementById('jobCharge').value = r.charge || '';
  document.getElementById('jobNote').value = r.note || '';
}

function refreshSavedRecords() {
  if (document.getElementById('tab-saved')?.classList.contains('active')) runSearch();
}

async function saveUiFilters() {
  await window.api.state.save({
    savedRecordsFilters: {
      searchInvoice: document.getElementById('searchInvoice').value,
      searchName: document.getElementById('searchName').value,
      searchDate: document.getElementById('searchDate').value,
      searchRecordType: document.getElementById('searchRecordType').value,
      searchStatus: document.getElementById('searchStatus').value
    }
  });
}
