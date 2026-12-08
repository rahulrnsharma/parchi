/**
 * invoiceModal.js — the shared "View" modal used by both the Due tab and
 * the Customers tab's bill history. `openInvoiceModal(id)` gives the full
 * Sale-bill experience (line items, next-payment-date, add payment with
 * mode, payment history); `openReadOnlyPreview(html)` is for the other 4
 * record types, which don't have comparable due/partial tracking — it just
 * reuses whichever buildXHtml() that type already has, no payment UI.
 */
let _currentModalSaleId = null;

function initInvoiceModal() {
  document.getElementById('invoiceModalClose').addEventListener('click', closeInvoiceModal);
  document.getElementById('invoiceModal').addEventListener('click', (e) => {
    if (e.target.id === 'invoiceModal') closeInvoiceModal();
  });
}

function closeInvoiceModal() {
  document.getElementById('invoiceModal').classList.remove('open');
  _currentModalSaleId = null;
}

/** Read-only path for Advance/Order/Old Sale/Job Card rows — just the
 *  existing print-preview HTML for that record type, no payment tracking. */
function openReadOnlyPreview(html) {
  document.getElementById('invoiceModalBody').innerHTML = `<div class="invoice-modal-readonly-body">${html.replace('__COPY_LABEL__', 'VIEW')}</div>`;
  document.getElementById('invoiceModal').classList.add('open');
}

async function openInvoiceModal(saleId) {
  const r = await callApi(window.api.sale.get(saleId));
  if (!r) return;
  _currentModalSaleId = saleId;
  renderInvoiceModalBody(r);
  document.getElementById('invoiceModal').classList.add('open');
}

const PAY_MODE_LABEL_KEYS = { cash: 'pay_mode_cash', upi: 'pay_mode_upi', bank: 'pay_mode_bank' };

function renderInvoiceModalBody(r) {
  const shop = cachedShopConfig || {};
  const totalPaid = (r.payments || []).reduce((s, p) => s + p.amount, 0);
  const status = computeStatus(r.grandTotal, totalPaid);
  const isGst = r.mode === 'gst';

  const rowsHtml = (r.rows || []).filter((row) => row.desc || row.amount).map((row, i) => `
    <tr>
      <td>${i + 1}</td>
      <td style="text-align:left;">${escapeHtml(row.desc)}</td>
      <td>${row.material === 'service' ? '-' : row.netWt || ''}</td>
      <td>${row.material === 'service' ? '-' : row.rate || ''}</td>
      <td>${fmtMoney(row.makingAmount || 0)}</td>
      <td>${fmtMoney(row.amount || 0)}</td>
    </tr>`).join('');

  const payRows = computePaymentRows(r.grandTotal, r.payments);
  const paymentHistoryHtml = payRows.length
    ? `<table class="data-table"><thead><tr><th>#</th><th>${t('date_label')}</th><th>${t('th_amount')}</th><th>${t('pay_mode_label')}</th><th>Balance</th></tr></thead>
       <tbody>${payRows.map((p, i) => `<tr><td>${i + 1}</td><td>${p.date}</td><td>${fmtMoney(p.amount)}</td><td>${t(PAY_MODE_LABEL_KEYS[p.mode] ? PAY_MODE_LABEL_KEYS[p.mode] : 'pay_mode_cash')}</td><td>${fmtMoney(p.balance)}</td></tr>`).join('')}</tbody></table>`
    : `<div class="empty-note">${currentLang === 'hi' ? 'अभी तक कोई payment नहीं' : 'No payments yet'}</div>`;

  const canPay = status.kind === 'due' || status.kind === 'partial';

  document.getElementById('invoiceModalBody').innerHTML = `
    <div class="invoice-modal-header">
      <div>
        <h2>${isGst ? 'GST' : 'Estimation'} — ${escapeHtml(r.invoiceNo)}</h2>
        <div class="sub">${t('date_label')}: ${r.date}${r.revision > 1 ? ' (Rev.' + r.revision + ')' : ''}</div>
      </div>
      <div>${statusBadgeHtml(status)}</div>
    </div>

    <div class="invoice-modal-parties">
      <div class="party">
        <b>Bill To</b>
        ${escapeHtml(r.custName || '')}<br>
        ${r.custMobile ? escapeHtml(r.custMobile) + '<br>' : ''}
        ${r.custAddress ? escapeHtml(r.custAddress) + '<br>' : ''}
        ${isGst ? `GSTIN: ${escapeHtml(r.buyerGstin || '-')} | PAN: ${escapeHtml(r.buyerPan || '-')}` : ''}
      </div>
      <div class="party">
        <b>Shop</b>
        ${shop.logoImageData ? `<img src="${shop.logoImageData}"><br>` : ''}
        ${escapeHtml(shop.shopName || '')}<br>
        ${escapeHtml(shop.address || '')}<br>
        ${shop.mobile ? 'Mob: ' + escapeHtml(shop.mobile) : ''}${shop.gstin ? ' | GSTIN: ' + escapeHtml(shop.gstin) : ''}
      </div>
    </div>

    <div class="invoice-modal-section-title">${currentLang === 'hi' ? 'Items' : 'Line Items'}</div>
    <table class="data-table"><thead><tr><th>#</th><th>${t('th_description')}</th><th>${t('th_netwt')}</th><th>${t('th_rate')}</th><th>${t('th_making')}</th><th>${t('th_amount')}</th></tr></thead><tbody>${rowsHtml}</tbody></table>
    <div style="margin-top:8px;width:260px;margin-left:auto;">
      <div style="display:flex;justify-content:space-between;padding:4px 0;"><span>${t('total_label')}</span><span>${fmtMoney(r.subtotal)}</span></div>
      ${isGst ? `<div style="display:flex;justify-content:space-between;padding:4px 0;"><span>${t('cgst_label')} ${r.cgstPct}%</span><span>${fmtMoney(r.cgstAmt)}</span></div><div style="display:flex;justify-content:space-between;padding:4px 0;"><span>${t('sgst_label')} ${r.sgstPct}%</span><span>${fmtMoney(r.sgstAmt)}</span></div>` : ''}
      <div style="display:flex;justify-content:space-between;padding:4px 0;font-weight:800;border-top:1px solid #ccc;"><span>${t('grandtotal_label')}</span><span>${fmtMoney(r.grandTotal)}</span></div>
    </div>

    <div class="invoice-modal-section-title">${t('expected_by_label')}</div>
    <div class="payment-row">
      <input type="date" id="modalExpectedDate" value="${r.expectedPaymentDate || ''}">
      <input type="text" id="modalExpectedNote" placeholder="Note" value="${escapeHtml(r.expectedPaymentNote || '')}" style="flex:1;min-width:120px;">
      <button type="button" class="btn btn-outline btn-sm" onclick="saveModalExpectedDate()">${t('save_btn')}</button>
    </div>

    ${canPay ? `
    <div class="invoice-modal-section-title">${t('add_payment_btn')}</div>
    <div class="payment-row">
      <input type="date" id="modalPayDate" value="${todayStr()}">
      <input type="number" id="modalPayAmount" placeholder="Amount" style="width:100px;">
      <select id="modalPayMode">
        <option value="cash">${t('pay_mode_cash')}</option>
        <option value="upi">${t('pay_mode_upi')}</option>
        <option value="bank">${t('pay_mode_bank')}</option>
      </select>
      <button type="button" class="btn btn-gold btn-sm" onclick="submitModalPayment()">${t('add_payment_btn')}</button>
    </div>
    <button type="button" class="btn btn-outline btn-sm" style="margin-bottom:10px;" onclick="submitSaleMarkNoPayment()" data-i18n="mark_no_payment_btn">Mark Completed — No Payment Due</button>
    ` : ''}

    <div class="invoice-modal-section-title">${currentLang === 'hi' ? 'Payment History' : 'Payment History'}</div>
    ${paymentHistoryHtml}
  `;
}

async function saveModalExpectedDate() {
  if (!_currentModalSaleId) return;
  const expectedPaymentDate = document.getElementById('modalExpectedDate').value;
  const expectedPaymentNote = document.getElementById('modalExpectedNote').value;
  const updated = await callApi(
    window.api.sale.updateExpectedPayment(_currentModalSaleId, { expectedPaymentDate, expectedPaymentNote }),
    currentLang === 'hi' ? 'Save नहीं हो पाया' : 'Could not save'
  );
  if (updated) {
    toast(currentLang === 'hi' ? 'Save हो गया' : 'Saved');
    renderInvoiceModalBody(updated);
    refreshBackgroundTabs();
  }
}

async function submitModalPayment() {
  if (!_currentModalSaleId) return;
  const date = document.getElementById('modalPayDate').value;
  const amount = parseFloat(document.getElementById('modalPayAmount').value);
  const mode = document.getElementById('modalPayMode').value;
  if (!date || !amount || amount <= 0) { toast(currentLang === 'hi' ? 'सही Date/Amount डालें' : 'Enter a valid date/amount', true); return; }
  const updated = await callApi(
    window.api.sale.addPayment(_currentModalSaleId, { date, amount, mode }),
    currentLang === 'hi' ? 'Payment add नहीं हो पाई' : 'Could not add payment'
  );
  if (updated) {
    toast(currentLang === 'hi' ? 'Payment जोड़ी गई' : 'Payment added');
    renderInvoiceModalBody(updated);
    refreshBackgroundTabs();
  }
}

async function submitSaleMarkNoPayment() {
  if (!_currentModalSaleId) return;
  const updated = await callApi(window.api.sale.markNoPaymentRequired(_currentModalSaleId), currentLang === 'hi' ? 'नहीं हो पाया' : 'Could not update');
  if (updated) {
    toast(currentLang === 'hi' ? 'Closed — No Payment Due' : 'Closed — No Payment Due');
    renderInvoiceModalBody(updated);
    refreshBackgroundTabs();
  }
}

/** After a modal action changes a bill's payment/due state, refresh
 *  whichever tab is behind the modal so numbers aren't stale once closed. */
function refreshBackgroundTabs() {
  if (document.getElementById('tab-due')?.classList.contains('active')) renderDueTab();
  if (document.getElementById('tab-customers')?.classList.contains('active') && currentCustomerMobile) {
    openCustomerDetail(currentCustomerMobile);
  }
  if (typeof refreshSavedRecords === 'function') refreshSavedRecords();
}

/**
 * Order lifecycle modal (requirements #2-#4) — reuses the same shared
 * scrim/card shell as openInvoiceModal() above, but its body walks through
 * three very different views depending on `order.stage`: estimation (just
 * a "Book This Order" action), booked (payments/gold-advance history + a
 * "Complete Order" action + quick add-payment/add-gold forms), completed
 * (final read-only settlement). Every action re-saves the SAME order
 * document — see orderService.js — never creates a new one.
 */
let _currentModalOrderId = null;

async function openOrderLifecycleModal(orderId) {
  const r = await callApi(window.api.order.get(orderId));
  if (!r) return;
  _currentModalOrderId = orderId;
  _currentModalSaleId = null; // exclusive with the Sale-bill modal state
  renderOrderLifecycleModalBody(r);
  document.getElementById('invoiceModal').classList.add('open');
}

function renderOrderLifecycleModalBody(order) {
  const shop = cachedShopConfig || {};
  let body = '';

  if (order.stage === 'estimation') {
    body = `
      <div class="invoice-modal-section-title">${currentLang === 'hi' ? 'Estimation' : 'Estimation'}</div>
      <div style="font-size:13px;line-height:1.7;">
        ${currentLang === 'hi' ? 'अनुमानित वज़न' : 'Est. Weight'}: ${order.estWeight}g<br>
        ${currentLang === 'hi' ? 'अनुमानित Making' : 'Est. Making Charge'}: ${fmtMoney(order.estMakingCharge)}<br>
        ${order.expectedDate ? t('expected_by_col') + ': ' + order.expectedDate + '<br>' : ''}
      </div>
      <div class="invoice-modal-section-title" data-i18n="order_book_title">Book This Order</div>
      <div class="field-row">
        <div class="field"><label data-i18n="order_booking_type_label">Booking Type</label>
          <select id="modalBookingType" onchange="document.getElementById('modalLockedRateField').style.display = this.value==='rate_locked' ? '' : 'none';">
            <option value="rate_locked" data-i18n="order_rate_locked_opt">Rate Locked (today's rate)</option>
            <option value="open_rate" data-i18n="order_open_rate_opt">Open Rate (delivery-day rate)</option>
          </select>
        </div>
        <div class="field" id="modalLockedRateField"><label data-i18n="order_locked_rate_label">Locked Rate/g</label><input type="number" id="modalLockedRate" value="${cachedRates.gold || ''}"></div>
        <div class="field"><label data-i18n="order_estimated_value_label">Estimated Value</label><input type="number" id="modalBookingEstValue" value="${order.estimatedValue || ''}"></div>
        <div class="field"><label>${t('date_label')}</label><input type="date" id="modalBookingDate" value="${todayStr()}"></div>
      </div>
      <div class="field-row">
        <div class="field"><label data-i18n="order_advance_amount_label">Advance Amount (cash)</label><input type="number" id="modalBookingAdvance" placeholder="0"></div>
        <div class="field"><label>${t('pay_mode_label')}</label><select id="modalBookingAdvanceMode"><option value="cash">${t('pay_mode_cash')}</option><option value="upi">${t('pay_mode_upi')}</option><option value="bank">${t('pay_mode_bank')}</option></select></div>
      </div>
      <div class="field-row">
        <div class="field"><label data-i18n="order_gold_gross_label">Gold Advance — Gross Wt (g)</label><input type="number" id="modalBookingGoldGross" placeholder="0"></div>
        <div class="field"><label data-i18n="order_gold_purity_label">Purity %</label><input type="number" id="modalBookingGoldPurity" placeholder="91.6" step="0.1"></div>
      </div>
      <div style="font-size:11.5px;color:var(--gray);margin-bottom:8px;" data-i18n="order_min_advance_hint">Shop's minimum booking advance guidance:</div>
      <button type="button" class="btn btn-gold btn-sm" onclick="submitBookOrder()" data-i18n="order_book_btn">Book Order</button>
    `;
  } else if (order.stage === 'booked') {
    const totalPaid = (order.payments || []).reduce((s, p) => s + p.amount, 0);
    const goldTotal = (order.metalAdvances || []).reduce((s, m) => s + m.fineWeight, 0);
    body = `
      <div class="invoice-modal-section-title">${currentLang === 'hi' ? 'Booked' : 'Booked'}</div>
      <div style="font-size:13px;line-height:1.7;">
        ${order.bookingType === 'rate_locked' ? t('order_rate_locked_opt') + ': ' + fmtMoney(order.lockedRate) + '/g' : t('order_open_rate_opt')}<br>
        ${currentLang === 'hi' ? 'अनुमानित मूल्य' : 'Estimated Value'}: ${fmtMoney(order.estimatedValue)}<br>
        ${currentLang === 'hi' ? 'भुगतान प्राप्त' : 'Paid So Far'}: ${fmtMoney(totalPaid)}<br>
        ${goldTotal ? (currentLang === 'hi' ? 'Gold Credit' : 'Gold Credit') + ': ' + goldTotal.toFixed(3) + 'g<br>' : ''}
      </div>

      <div class="invoice-modal-section-title">${t('add_payment_btn')}</div>
      <div class="payment-row">
        <input type="date" id="modalOrderPayDate" value="${todayStr()}">
        <input type="number" id="modalOrderPayAmount" placeholder="Amount" style="width:100px;">
        <select id="modalOrderPayMode"><option value="cash">${t('pay_mode_cash')}</option><option value="upi">${t('pay_mode_upi')}</option><option value="bank">${t('pay_mode_bank')}</option></select>
        <button type="button" class="btn btn-outline btn-sm" onclick="submitOrderPayment()">+</button>
      </div>
      <div class="invoice-modal-section-title" data-i18n="order_add_gold_title">Add Gold Advance</div>
      <div class="payment-row">
        <input type="date" id="modalOrderGoldDate" value="${todayStr()}">
        <input type="number" id="modalOrderGoldGross" placeholder="Gross Wt (g)" style="width:110px;">
        <input type="number" id="modalOrderGoldPurity" placeholder="Purity %" style="width:90px;" step="0.1">
        <button type="button" class="btn btn-outline btn-sm" onclick="submitOrderMetalAdvance()">+</button>
      </div>

      <div class="invoice-modal-section-title" data-i18n="order_complete_title">Complete Order (Delivery)</div>
      <div class="field-row">
        <div class="field"><label data-i18n="order_final_weight_label">Final Weight (g)</label><input type="number" id="modalFinalWeight"></div>
        <div class="field"><label data-i18n="order_final_making_label">Final Making Charge</label><input type="number" id="modalFinalMaking"></div>
        ${order.bookingType === 'open_rate' ? `<div class="field"><label data-i18n="order_final_rate_label">Today's Rate/g</label><input type="number" id="modalFinalRate" value="${cachedRates.gold || ''}"></div>` : ''}
        <div class="field"><label data-i18n="order_delivery_date_label">Delivery Date</label><input type="date" id="modalDeliveryDate" value="${todayStr()}"></div>
      </div>
      <div class="field-row">
        <div class="field"><label data-i18n="order_gold_apply_label">Gold Credit to Apply (g, max ${goldTotal.toFixed(3)})</label><input type="number" id="modalGoldApply" value="0" max="${goldTotal}" step="0.001"></div>
      </div>
      <button type="button" class="btn btn-gold btn-sm" onclick="submitCompleteOrder()" data-i18n="order_complete_btn">Complete Order</button>
      <div style="margin-top:10px;">
        <button type="button" class="btn btn-outline btn-sm" onclick="submitOrderMarkNoPayment()" data-i18n="mark_no_payment_btn">Mark Completed — No Payment Due</button>
      </div>
    `;
  } else {
    const totalPaid = (order.payments || []).reduce((s, p) => s + p.amount, 0);
    const goldApplied = (order.metalAdvances || []).reduce((s, m) => s + m.fineWeight, 0);
    const remaining = round2Local(order.finalTotalValue - totalPaid - goldApplied * order.finalRate);
    body = `
      <div class="invoice-modal-section-title">${currentLang === 'hi' ? 'Completed' : 'Completed'}</div>
      <div style="font-size:13px;line-height:1.7;">
        ${currentLang === 'hi' ? 'अंतिम वज़न' : 'Final Weight'}: ${order.finalWeight}g @ ${fmtMoney(order.finalRate)}/g<br>
        ${currentLang === 'hi' ? 'कुल राशि' : 'Total Value'}: ${fmtMoney(order.finalTotalValue)}<br>
        ${currentLang === 'hi' ? 'भुगतान प्राप्त' : 'Paid'}: ${fmtMoney(totalPaid)}<br>
        ${order.deliveryDate ? (currentLang === 'hi' ? 'Delivery दिनांक' : 'Delivery Date') + ': ' + order.deliveryDate + '<br>' : ''}
        <b>${t('remaining_due_label')} ${fmtMoney(remaining)}</b>
      </div>
      ${order.noPaymentRequired ? `<div class="empty-note">${currentLang === 'hi' ? 'No Payment Due के रूप में बंद' : 'Closed — No Payment Due'}</div>` :
        (remaining > 0 ? `<button type="button" class="btn btn-outline btn-sm" onclick="submitOrderMarkNoPayment()" data-i18n="mark_no_payment_btn">Mark Completed — No Payment Due</button>` : '')}
    `;
  }

  document.getElementById('invoiceModalBody').innerHTML = `
    <div class="invoice-modal-header">
      <div><h2>${currentLang === 'hi' ? 'Order' : 'Order'} — ${escapeHtml(order.invoiceNo)}</h2><div class="sub">${t('date_label')}: ${order.date}</div></div>
      <div>${escapeHtml(order.stage.toUpperCase())}</div>
    </div>
    <div class="invoice-modal-parties">
      <div class="party"><b>${currentLang === 'hi' ? 'ग्राहक' : 'Customer'}</b>${escapeHtml(order.custName || '')}<br>${order.custMobile ? escapeHtml(order.custMobile) + '<br>' : ''}</div>
      <div class="party"><b>${currentLang === 'hi' ? 'Order' : 'Order'}</b>${escapeHtml(order.orderDesc || '')}</div>
    </div>
    ${body}
  `;
  applyLang();
  const lockedField = document.getElementById('modalLockedRateField');
  if (lockedField) lockedField.style.display = document.getElementById('modalBookingType').value === 'rate_locked' ? '' : 'none';
}

function round2Local(n) { return Math.round((Number(n) || 0) * 100) / 100; }

async function submitBookOrder() {
  if (!_currentModalOrderId) return;
  const bookingType = document.getElementById('modalBookingType').value;
  const lockedRate = document.getElementById('modalLockedRate').value;
  const estimatedValue = document.getElementById('modalBookingEstValue').value;
  const bookingDate = document.getElementById('modalBookingDate').value;
  const advAmount = parseFloat(document.getElementById('modalBookingAdvance').value) || 0;
  const advMode = document.getElementById('modalBookingAdvanceMode').value;
  const goldGross = parseFloat(document.getElementById('modalBookingGoldGross').value) || 0;
  const goldPurity = parseFloat(document.getElementById('modalBookingGoldPurity').value) || 0;

  const fields = {
    bookingType, lockedRate, estimatedValue, bookingDate,
    initialPayment: advAmount > 0 ? { date: bookingDate, amount: advAmount, mode: advMode } : null,
    metalAdvances: goldGross > 0 ? [{ date: bookingDate, grossWeight: goldGross, purityPercent: goldPurity }] : []
  };
  const updated = await callApi(window.api.order.bookOrder(_currentModalOrderId, fields), currentLang === 'hi' ? 'Booking नहीं हो पाई' : 'Could not book order');
  if (updated) {
    toast(currentLang === 'hi' ? 'Order booked हो गया' : 'Order booked');
    renderOrderLifecycleModalBody(updated);
    refreshBackgroundTabs();
  }
}

async function submitOrderPayment() {
  if (!_currentModalOrderId) return;
  const date = document.getElementById('modalOrderPayDate').value;
  const amount = parseFloat(document.getElementById('modalOrderPayAmount').value);
  const mode = document.getElementById('modalOrderPayMode').value;
  if (!date || !amount || amount <= 0) { toast(currentLang === 'hi' ? 'सही Date/Amount डालें' : 'Enter a valid date/amount', true); return; }
  const updated = await callApi(window.api.order.addOrderPayment(_currentModalOrderId, { date, amount, mode }), currentLang === 'hi' ? 'Payment नहीं हो पाई' : 'Could not add payment');
  if (updated) {
    toast(currentLang === 'hi' ? 'Payment जोड़ी गई' : 'Payment added');
    renderOrderLifecycleModalBody(updated);
    refreshBackgroundTabs();
  }
}

async function submitOrderMetalAdvance() {
  if (!_currentModalOrderId) return;
  const date = document.getElementById('modalOrderGoldDate').value;
  const grossWeight = parseFloat(document.getElementById('modalOrderGoldGross').value);
  const purityPercent = parseFloat(document.getElementById('modalOrderGoldPurity').value);
  if (!date || !grossWeight || !purityPercent) { toast(currentLang === 'hi' ? 'सही Weight/Purity डालें' : 'Enter a valid weight/purity', true); return; }
  const updated = await callApi(window.api.order.addMetalAdvance(_currentModalOrderId, { date, grossWeight, purityPercent }), currentLang === 'hi' ? 'Gold advance नहीं हो पाई' : 'Could not add gold advance');
  if (updated) {
    toast(currentLang === 'hi' ? 'Gold advance जोड़ी गई' : 'Gold advance added');
    renderOrderLifecycleModalBody(updated);
    refreshBackgroundTabs();
  }
}

async function submitCompleteOrder() {
  if (!_currentModalOrderId) return;
  const finalWeight = document.getElementById('modalFinalWeight').value;
  const finalMakingCharge = document.getElementById('modalFinalMaking').value;
  const finalRateField = document.getElementById('modalFinalRate');
  const finalRate = finalRateField ? finalRateField.value : undefined;
  const deliveryDate = document.getElementById('modalDeliveryDate').value;
  const goldGramsApplied = document.getElementById('modalGoldApply').value;
  const updated = await callApi(
    window.api.order.completeOrder(_currentModalOrderId, { finalWeight, finalMakingCharge, finalRate, deliveryDate, goldGramsApplied }),
    currentLang === 'hi' ? 'Complete नहीं हो पाया' : 'Could not complete order'
  );
  if (updated) {
    toast(currentLang === 'hi' ? 'Order complete हो गया' : 'Order completed');
    renderOrderLifecycleModalBody(updated);
    refreshBackgroundTabs();
  }
}

async function submitOrderMarkNoPayment() {
  if (!_currentModalOrderId) return;
  const updated = await callApi(window.api.order.markCompletedNoPayment(_currentModalOrderId), currentLang === 'hi' ? 'नहीं हो पाया' : 'Could not update');
  if (updated) {
    toast(currentLang === 'hi' ? 'Closed — No Payment Due' : 'Closed — No Payment Due');
    renderOrderLifecycleModalBody(updated);
    refreshBackgroundTabs();
  }
}
