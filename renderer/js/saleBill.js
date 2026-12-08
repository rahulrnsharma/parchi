/**
 * saleBill.js — the New Sale Bill screen. All calculation math mirrors
 * db/services/calc.js exactly (same formulas), so the live preview here
 * always matches what the server will persist. The server still recomputes
 * and validates independently before saving — this is UI convenience only.
 */
let rowCounter = 0;
let exRowCounter = 0;
let currentMode = 'estimation';
let editingSaleId = null;
let newBillPayments = [];
const DEFAULT_ROWS = 7;
let cachedRates = { gold: 0, silver: 0 };
let cachedShopConfig = null;

/**
 * Gold/silver rate must be re-entered every morning rather than silently
 * carrying over yesterday's — a stale rate baked into a bill is a real
 * money mistake. If the last save wasn't today, blank out the in-memory
 * rate (so materialChange()'s row auto-fill doesn't use it either) without
 * touching the stored value itself, which stays for history/audit.
 */
function applyRateStalenessCheck() {
  const savedDate = cachedRates.updatedAt ? new Date(cachedRates.updatedAt).toISOString().slice(0, 10) : null;
  if (savedDate !== todayStr()) {
    cachedRates = { ...cachedRates, gold: 0, silver: 0 };
  }
}

async function initSaleBillTab() {
  cachedShopConfig = await callApi(window.api.shop.get());
  cachedRates = await callApi(window.api.rates.get()) || { gold: 0, silver: 0 };
  applyRateStalenessCheck();
  document.getElementById('goldRate').value = cachedRates.gold || '';
  document.getElementById('silverRate').value = cachedRates.silver || '';
  document.querySelectorAll('.titlecase-in').forEach(attachTitleCase);
  attachCustomerAutocomplete(document.getElementById('custName'), document.getElementById('custNameAcList'), document.getElementById('custName'), document.getElementById('custMobile'), document.getElementById('custAddress'));
  attachCustomerAutocomplete(document.getElementById('custMobile'), document.getElementById('custMobileAcList'), document.getElementById('custName'), document.getElementById('custMobile'), document.getElementById('custAddress'));
  await resetSaleForm();
}

async function saveRates() {
  const g = parseFloat(document.getElementById('goldRate').value) || 0;
  const s = parseFloat(document.getElementById('silverRate').value) || 0;
  const data = await callApi(window.api.rates.set(g, s), 'Rate save failed');
  if (data) {
    cachedRates = data;
    const note = document.getElementById('rateNote');
    note.textContent = currentLang === 'hi' ? 'Rate Saved' : 'Saved';
    setTimeout(() => (note.textContent = ''), 2500);
  }
}

function setMode(mode) {
  currentMode = mode;
  document.getElementById('modeEstBtn').classList.toggle('active', mode === 'estimation');
  document.getElementById('modeGstBtn').classList.toggle('active', mode === 'gst');
  document.getElementById('billFormCard').classList.toggle('mode-gst', mode === 'gst');
  calcTotals();
}

/* ---- Autocomplete ---- */
function attachAutocomplete(input, listDiv) {
  let items = [];
  let activeIdx = -1;
  function render() {
    if (items.length === 0) { listDiv.innerHTML = ''; listDiv.style.display = 'none'; return; }
    listDiv.innerHTML = items.map((it, i) => `<div class="ac-item ${i === activeIdx ? 'active' : ''}" data-i="${i}">${escapeHtml(it)}</div>`).join('');
    listDiv.style.display = 'block';
  }
  function selectActive() {
    if (activeIdx >= 0 && items[activeIdx] != null) input.value = items[activeIdx];
    items = []; activeIdx = -1; render();
  }
  const STATIC_ITEMS = [
    "Gold Ring", "Gold Chain", "Gold Bangle", "Gold Necklace", "Gold Earrings", "Gold Bracelet", "Gold Mangalsutra",
    "Silver Payal", "Silver Chain", "Silver Bichhiya", "Silver Coin", "Silver Bowl"
  ];
  input.addEventListener('input', () => {
    const v = input.value.trim().toLowerCase();
    if (!v) { items = []; activeIdx = -1; render(); return; }
    const custom = (cachedShopConfig?.customSuggestions || []);
    const all = Array.from(new Set([...custom, ...STATIC_ITEMS]));
    items = all.filter((s) => s.toLowerCase().includes(v)).slice(0, 7);
    activeIdx = items.length ? 0 : -1;
    render();
  });
  input.addEventListener('keydown', (e) => {
    if (listDiv.style.display !== 'block' || items.length === 0) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % items.length; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = (activeIdx - 1 + items.length) % items.length; render(); }
    else if (e.key === 'Tab') { if (activeIdx >= 0) selectActive(); }
    else if (e.key === 'Enter') { e.preventDefault(); selectActive(); }
    else if (e.key === 'Escape') { items = []; activeIdx = -1; render(); }
  });
  listDiv.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.ac-item');
    if (!el) return;
    activeIdx = parseInt(el.dataset.i, 10);
    selectActive();
  });
  input.addEventListener('blur', () => {
    input.value = toTitleCase(input.value);
    setTimeout(() => { items = []; activeIdx = -1; render(); }, 150);
  });
}

/* ---- Amount double-click lock/unlock ---- */
function attachAmountDblClick(inputEl, onToggle) {
  inputEl.addEventListener('dblclick', () => {
    if (inputEl.readOnly) {
      inputEl.readOnly = false; inputEl.dataset.locked = '1'; inputEl.classList.add('unlocked'); inputEl.focus();
    } else {
      inputEl.readOnly = true; inputEl.dataset.locked = ''; inputEl.classList.remove('unlocked');
      if (onToggle) onToggle();
    }
  });
}
function toggleGrandLock() {
  const el = document.getElementById('dispGrand');
  if (el.readOnly) {
    el.readOnly = false; el.dataset.locked = '1'; el.classList.add('unlocked');
    el.value = el.value.replace(/^Rs\.?/, '').trim(); el.focus();
  } else {
    el.readOnly = true; el.dataset.locked = ''; el.classList.remove('unlocked');
    calcTotals();
  }
}

/* ---- Rows ---- */
function addRow(data) {
  rowCounter++;
  const id = 'r' + rowCounter + '_' + Date.now();
  const tbody = document.getElementById('billRows');
  const tr = document.createElement('tr');
  tr.id = id;
  const mat = (data && data.material) || 'gold';
  tr.innerHTML = `
    <td class="row-num">${tbody.children.length + 1}</td>
    <td class="desc-cell"><div class="ac-wrap"><input type="text" class="desc-in" value="${data && data.desc ? escapeHtml(data.desc) : ''}"><div class="ac-list" style="display:none;"></div></div></td>
    <td class="gst-only-inline"><input type="text" class="hsn-in" placeholder="7113" value="${data && data.hsn ? escapeHtml(data.hsn) : ''}"></td>
    <td><input type="number" class="net-in" step="0.001" value="${data && data.netWt ? data.netWt : ''}" oninput="calcTotals()"></td>
    <td>
      <select class="mat-select" onchange="materialChange(this)">
        <option value="gold" ${mat === 'gold' ? 'selected' : ''}>Gold</option>
        <option value="silver" ${mat === 'silver' ? 'selected' : ''}>Silver</option>
        <option value="other" ${mat === 'other' ? 'selected' : ''}>Other</option>
        <option value="service" ${mat === 'service' ? 'selected' : ''}>Service/Other Charge</option>
      </select>
    </td>
    <td><input type="number" class="rate-in" step="0.01" value="${data && data.rate ? data.rate : ''}" oninput="calcTotals()"></td>
    <td>
      <div class="making-cell">
        <select class="making-type" onchange="calcTotals()">
          <option value="percent" ${!data || data.makingType === 'percent' ? 'selected' : ''}>%</option>
          <option value="pergram" ${data && data.makingType === 'pergram' ? 'selected' : ''}>Rs./gram</option>
          <option value="lumpsum" ${data && data.makingType === 'lumpsum' ? 'selected' : ''}>Total Rs.</option>
        </select>
        <input type="number" class="making-val" step="0.01" placeholder="value" value="${data && data.makingValue != null ? data.makingValue : ''}" oninput="calcTotals()">
        <input type="text" class="othercharge-label-in" placeholder="Hallmark etc." style="width:76px;font-size:11px;margin-top:2px;" value="${data && data.otherChargeLabel ? escapeHtml(data.otherChargeLabel) : ''}">
        <input type="number" class="othercharge-amt-in" step="0.01" placeholder="Charge Rs." style="width:76px;font-size:11px;" value="${data && data.otherChargeAmount ? data.otherChargeAmount : ''}" oninput="calcTotals()">
      </div>
    </td>
    <td><input type="number" class="amount-in" step="0.01" readonly value="${data && data.amount ? data.amount : '0.00'}" oninput="calcTotals()"></td>
    <td><button type="button" class="rm-row-btn" onclick="removeRow('${id}')">X</button></td>
  `;
  tbody.appendChild(tr);
  attachAutocomplete(tr.querySelector('.desc-in'), tr.querySelector('.ac-list'));
  const amountInput = tr.querySelector('.amount-in');
  attachAmountDblClick(amountInput, calcTotals);
  if (data && data.locked) { amountInput.readOnly = false; amountInput.dataset.locked = '1'; amountInput.classList.add('unlocked'); }
  // Skip the auto-fill-from-cachedRates step only when this row is being
  // loaded with its OWN historical rate (editing/duplicating a saved bill)
  // — a genuinely new blank row should get today's rate immediately, not
  // require the shop to re-pick the material (which is already selected,
  // so re-picking the same option doesn't even fire a change event) just
  // to trigger the auto-fill.
  materialChange(tr.querySelector('.mat-select'), !!(data && data.rate));
  if (data && data.rate) tr.querySelector('.rate-in').value = data.rate;
  if (data && data.amount != null) amountInput.value = data.amount;
  calcTotals();
}
function removeRow(id) {
  document.getElementById(id)?.remove();
  document.querySelectorAll('#billRows tr').forEach((tr, i) => { tr.querySelector('.row-num').textContent = i + 1; });
  calcTotals();
}
function materialChange(sel, skipRateOverwrite) {
  const tr = sel.closest('tr');
  const rateInput = tr.querySelector('.rate-in');
  const netInput = tr.querySelector('.net-in');
  const makingType = tr.querySelector('.making-type');
  const makingVal = tr.querySelector('.making-val');
  const amountInput = tr.querySelector('.amount-in');
  if (sel.value === 'service') {
    netInput.disabled = true; rateInput.disabled = true; makingType.disabled = true; makingVal.disabled = true;
    amountInput.readOnly = false; amountInput.classList.add('editable-amount');
  } else {
    netInput.disabled = false; rateInput.disabled = false; makingType.disabled = false; makingVal.disabled = false;
    if (amountInput.dataset.locked !== '1') { amountInput.readOnly = true; amountInput.classList.remove('editable-amount'); }
    if (!skipRateOverwrite) {
      if (sel.value === 'gold') rateInput.value = cachedRates.gold || '';
      else if (sel.value === 'silver') rateInput.value = cachedRates.silver || '';
    }
  }
  calcTotals();
}
function isRowLocked(tr) {
  const material = tr.querySelector('.mat-select').value;
  return material === 'service' || tr.querySelector('.amount-in').dataset.locked === '1';
}

/* ---- Old Exchange ---- */
function addExchangeRow(data) {
  exRowCounter++;
  const id = 'ex' + exRowCounter + '_' + Date.now();
  const tbody = document.getElementById('exchangeRows');
  const tr = document.createElement('tr');
  tr.id = id;
  tr.innerHTML = `
    <td><input type="text" class="exdesc-in" value="${data && data.desc ? escapeHtml(data.desc) : ''}"></td>
    <td><input type="number" class="exwt-in" step="0.001" value="${data && data.weight ? data.weight : ''}"></td>
    <td><input type="number" class="examt-in" step="0.01" value="${data && data.amount ? data.amount : ''}" oninput="calcTotals()"></td>
    <td><button type="button" class="rm-row-btn" onclick="removeExchangeRow('${id}')">X</button></td>
  `;
  tbody.appendChild(tr);
  attachTitleCase(tr.querySelector('.exdesc-in'));
  calcTotals();
}
function removeExchangeRow(id) {
  document.getElementById(id)?.remove();
  calcTotals();
}

/* ---- Calculations (mirrors db/services/calc.js) ---- */
function calcTotals() {
  const rows = document.querySelectorAll('#billRows tr');
  let subtotal = 0;
  rows.forEach((tr) => {
    const amountInput = tr.querySelector('.amount-in');
    const locked = isRowLocked(tr);
    let amount = 0;
    if (locked) {
      amount = parseFloat(amountInput.value) || 0;
    } else {
      const netWt = parseFloat(tr.querySelector('.net-in').value) || 0;
      const rate = parseFloat(tr.querySelector('.rate-in').value) || 0;
      const mType = tr.querySelector('.making-type').value;
      const mVal = parseFloat(tr.querySelector('.making-val').value) || 0;
      const base = netWt * rate;
      let making = 0;
      if (mType === 'percent') making = (base * mVal) / 100;
      else if (mType === 'pergram') making = netWt * mVal;
      else if (mType === 'lumpsum') making = mVal;
      const otherCharge = parseFloat(tr.querySelector('.othercharge-amt-in').value) || 0;
      amount = base + making + otherCharge;
      tr.dataset.making = making.toFixed(2);
      amountInput.value = amount.toFixed(2);
    }
    subtotal += amount;
  });

  let exchangeTotal = 0;
  document.querySelectorAll('#exchangeRows tr').forEach((tr) => { exchangeTotal += parseFloat(tr.querySelector('.examt-in').value) || 0; });
  document.getElementById('exchangeTotalRow').style.display = exchangeTotal > 0 ? 'flex' : 'none';
  document.getElementById('dispExchange').textContent = '-' + fmtMoney(exchangeTotal);

  const discountType = document.getElementById('discountType').value === 'percent' ? 'percent' : 'flat';
  const discountValue = parseFloat(document.getElementById('discountValue').value) || 0;
  const discountAmount = discountType === 'percent' ? (subtotal * discountValue) / 100 : discountValue;
  document.getElementById('dispDiscount').textContent = '-' + fmtMoney(discountAmount);

  let cgstAmt = 0, sgstAmt = 0;
  if (currentMode === 'gst') {
    const cgstPct = parseFloat(document.getElementById('cgstPct').value) || 0;
    const sgstPct = parseFloat(document.getElementById('sgstPct').value) || 0;
    cgstAmt = (subtotal * cgstPct) / 100;
    sgstAmt = (subtotal * sgstPct) / 100;
  }
  const preRound = subtotal + cgstAmt + sgstAmt - exchangeTotal - discountAmount;
  const autoGrand = Math.round(preRound);
  const roundOff = autoGrand - preRound;

  document.getElementById('dispSubtotal').textContent = fmtMoney(subtotal);
  document.getElementById('dispCgst').textContent = fmtMoney(cgstAmt);
  document.getElementById('dispSgst').textContent = fmtMoney(sgstAmt);
  document.getElementById('dispRound').textContent = fmtMoney(roundOff);

  const grandEl = document.getElementById('dispGrand');
  let finalGrand = autoGrand;
  if (grandEl.dataset.locked === '1') finalGrand = parseFloat(grandEl.value) || 0;
  else grandEl.value = 'Rs.' + autoGrand.toFixed(2);

  updateDueDisplay(finalGrand);
  return { subtotal, cgstAmt, sgstAmt, exchangeTotal, discountType, discountValue, discountAmount, roundOff, grandTotal: finalGrand, grandTotalLocked: grandEl.dataset.locked === '1' };
}

function computeStatus(grandTotal, totalPaid) {
  if (grandTotal < 0) {
    const owed = Math.abs(grandTotal);
    const remaining = owed - totalPaid;
    return { kind: remaining <= 0 ? 'advance_settled' : 'advance', remaining };
  }
  const remaining = grandTotal - totalPaid;
  if (remaining <= 0) return { kind: 'paid', remaining: 0 };
  if (totalPaid > 0) return { kind: 'partial', remaining };
  return { kind: 'due', remaining };
}
function statusBadgeHtml(status) {
  const labels = { due: t('status_due'), partial: t('status_partial'), paid: t('status_paid'), advance: t('status_advance'), advance_settled: t('status_paid') };
  const cls = { due: 'due', partial: 'partial', paid: 'paid', advance: 'advance', advance_settled: 'paid' };
  return `<span class="badge ${cls[status.kind]}">${labels[status.kind]}</span>`;
}

/* ---- Due / Payments ---- */
function toggleDue() {
  const checked = document.getElementById('isDue').checked;
  document.getElementById('dueDetails').style.display = checked ? 'block' : 'none';
  const payDateEl = document.getElementById('newPayDate');
  if (checked && !payDateEl.value) payDateEl.value = todayStr();
  calcTotals();
}
function currentRemaining() {
  const grandTotal = calcTotals().grandTotal;
  const totalPaid = newBillPayments.reduce((s, p) => s + p.amount, 0);
  return { grandTotal, status: computeStatus(grandTotal, totalPaid) };
}
function addPaymentNew() {
  const d = document.getElementById('newPayDate').value;
  const a = parseFloat(document.getElementById('newPayAmt').value);
  if (!d || !a || a <= 0) { toast(currentLang === 'hi' ? 'कृपया सही Date और Amount डालें' : 'Please enter a valid date and amount', true); return; }
  const { status } = currentRemaining();
  const maxAllowed = Math.abs(status.remaining);
  if (a > maxAllowed + 0.01) { toast(currentLang === 'hi' ? `Payment amount ${fmtMoney(maxAllowed)} से ज़्यादा नहीं हो सकता` : `Payment cannot exceed ${fmtMoney(maxAllowed)}`, true); return; }
  newBillPayments.push({ date: d, amount: a });
  document.getElementById('newPayAmt').value = '';
  renderPaymentsNew();
  calcTotals();
}
function quickMarkFullyPaid() {
  if (!document.getElementById('isDue').checked) { document.getElementById('isDue').checked = true; toggleDue(); }
  const { status } = currentRemaining();
  const remaining = Math.abs(status.remaining);
  if (remaining <= 0) { toast(currentLang === 'hi' ? 'यह बिल पहले ही पूरा paid है' : 'Already fully paid', true); return; }
  newBillPayments.push({ date: todayStr(), amount: remaining });
  renderPaymentsNew();
  calcTotals();
}
function removePaymentNew(idx) {
  newBillPayments.splice(idx, 1);
  renderPaymentsNew();
  calcTotals();
}
function renderPaymentsNew() {
  const el = document.getElementById('paymentsListNew');
  if (newBillPayments.length === 0) { el.innerHTML = `<div style="color:#888;font-size:12px;">${currentLang === 'hi' ? 'अभी कोई payment नहीं जोड़ी गई' : 'No payments added yet'}</div>`; return; }
  el.innerHTML = newBillPayments.map((p, i) => `<div class="payment-row">${p.date} - ${fmtMoney(p.amount)} <button type="button" class="rm-row-btn" onclick="removePaymentNew(${i})">X</button></div>`).join('');
}
function updateDueDisplay(grandTotal) {
  const totalPaid = newBillPayments.reduce((s, p) => s + p.amount, 0);
  const status = computeStatus(grandTotal, totalPaid);
  document.getElementById('remainingDueNew').textContent = fmtMoney(Math.abs(status.remaining));
  document.getElementById('dueStatusNew').innerHTML = document.getElementById('isDue').checked ? statusBadgeHtml(status) : '';
}

/* ---- Collect / Save ---- */
function collectSalePayload() {
  const rows = [];
  document.querySelectorAll('#billRows tr').forEach((tr) => {
    rows.push({
      desc: tr.querySelector('.desc-in').value,
      hsn: tr.querySelector('.hsn-in').value,
      netWt: parseFloat(tr.querySelector('.net-in').value) || 0,
      material: tr.querySelector('.mat-select').value,
      rate: parseFloat(tr.querySelector('.rate-in').value) || 0,
      makingType: tr.querySelector('.making-type').value,
      makingValue: parseFloat(tr.querySelector('.making-val').value) || 0,
      otherChargeLabel: tr.querySelector('.othercharge-label-in').value,
      otherChargeAmount: parseFloat(tr.querySelector('.othercharge-amt-in').value) || 0,
      amount: parseFloat(tr.querySelector('.amount-in').value) || 0,
      locked: isRowLocked(tr) && tr.querySelector('.mat-select').value !== 'service'
    });
  });
  const oldExchange = [];
  document.querySelectorAll('#exchangeRows tr').forEach((tr) => {
    oldExchange.push({ desc: tr.querySelector('.exdesc-in').value, weight: parseFloat(tr.querySelector('.exwt-in').value) || 0, amount: parseFloat(tr.querySelector('.examt-in').value) || 0 });
  });
  const totals = calcTotals();
  return {
    _id: editingSaleId || undefined,
    mode: currentMode,
    invoiceNo: document.getElementById('invoiceNo').value,
    date: document.getElementById('billDate').value,
    custName: document.getElementById('custName').value,
    custMobile: document.getElementById('custMobile').value,
    custAddress: document.getElementById('custAddress').value,
    buyerGstin: document.getElementById('buyerGstin').value,
    buyerPan: document.getElementById('buyerPan').value,
    showMaking: document.getElementById('showMakingBill').value === 'yes',
    rows,
    oldExchange,
    cgstPct: parseFloat(document.getElementById('cgstPct').value) || 0,
    sgstPct: parseFloat(document.getElementById('sgstPct').value) || 0,
    discountType: totals.discountType,
    discountValue: totals.discountValue,
    grandTotalLocked: totals.grandTotalLocked,
    grandTotal: totals.grandTotal,
    isDue: document.getElementById('isDue').checked,
    payments: newBillPayments.slice(),
    expectedPaymentDate: document.getElementById('expectedPaymentDate').value,
    expectedPaymentNote: document.getElementById('expectedPaymentNote').value
  };
}

function billHasAnyEntry(payload) {
  return (payload.rows || []).some((r) => (r.desc && r.desc.trim()) || Math.abs(r.amount || 0) > 0);
}

const saveSaleBill = guardedSave(async function saveSaleBill(copies) {
  if (!document.getElementById('invoiceNo').value) { toast(currentLang === 'hi' ? 'Invoice No. जरूरी है' : 'Invoice No. is required', true); return; }
  const payload = collectSalePayload();
  if (!billHasAnyEntry(payload)) {
    toast(currentLang === 'hi' ? 'कृपया कम से कम एक item जोड़ें — खाली bill save नहीं हो सकता' : 'Please add at least one item — an empty bill cannot be saved', true);
    return;
  }
  const saved = await callApi(window.api.sale.save(payload), currentLang === 'hi' ? 'Bill save नहीं हो पाया' : 'Bill could not be saved');
  if (!saved) return;

  const pdfResult = await callApi(window.api.sale.generatePdf(saved._id));
  if (!pdfResult) toast(currentLang === 'hi' ? 'PDF save नहीं हो पाई, लेकिन bill save हो गया' : 'PDF could not be saved, but the bill was saved', true);

  if (copies) {
    const totalPaid = (saved.payments || []).reduce((s, p) => s + p.amount, 0);
    const opts = getQrOpts('saleQrInclude', 'saleQrAmount', saved.grandTotal - totalPaid);
    await printHtml(null, copies, `${saved.mode === 'gst' ? 'GST' : 'Estimation'}-${saved.invoiceNo}`, null, {
      recordType: 'sale', record: saved, buildFn: buildSaleBillHtml, opts
    });
  }

  toast(currentLang === 'hi' ? 'Bill save हो गया' : 'Bill saved');
  await resetSaleForm();
  if (typeof refreshSavedRecords === 'function') refreshSavedRecords();
});

async function resetSaleForm() {
  editingSaleId = null;
  document.getElementById('billRows').innerHTML = '';
  document.getElementById('exchangeRows').innerHTML = '';
  rowCounter = 0; exRowCounter = 0;
  for (let i = 0; i < DEFAULT_ROWS; i++) addRow();
  const nextInv = await callApi(window.api.sale.peekNextInvoice());
  document.getElementById('invoiceNo').value = nextInv || '101';
  document.getElementById('billDate').value = todayStr();
  document.getElementById('custName').value = '';
  document.getElementById('custMobile').value = '';
  document.getElementById('custAddress').value = '';
  document.getElementById('buyerGstin').value = '';
  document.getElementById('buyerPan').value = '';
  document.getElementById('discountType').value = 'flat';
  document.getElementById('discountValue').value = 0;
  document.getElementById('isDue').checked = false;
  document.getElementById('dueDetails').style.display = 'none';
  document.getElementById('newPayDate').value = todayStr();
  document.getElementById('expectedPaymentDate').value = '';
  document.getElementById('expectedPaymentNote').value = '';
  document.getElementById('showMakingBill').value = cachedShopConfig?.showMakingDefault === false ? 'no' : 'yes';
  const grandEl = document.getElementById('dispGrand');
  grandEl.readOnly = true; grandEl.dataset.locked = ''; grandEl.classList.remove('unlocked');
  newBillPayments = [];
  renderPaymentsNew();
  document.getElementById('saleQrInclude').checked = true;
  document.getElementById('saleQrAmount').value = '';
  setMode('estimation');
  calcTotals();
  document.getElementById('salePreviewBox').style.display = 'none';
}

/* ---- Print HTML builder ---- */
function computePaymentRows(grandTotal, payments) {
  let bal = grandTotal;
  return (payments || []).map((p) => { bal -= p.amount; return { id: p._id, date: p.date, amount: p.amount, balance: bal }; });
}
function buildSaleBillHtml(record, opts) {
  opts = opts || {};
  const template = opts.template || cachedShopConfig?.defaultTemplate || 'classic-7x8';
  const showBank = opts.showBank !== false;
  const showQr = opts.showQr !== false;
  const shop = cachedShopConfig || {};
  const isGst = record.mode === 'gst';
  const showMaking = record.showMaking !== false;
  const rowsHtml = record.rows.filter((r) => r.desc || r.netWt || r.amount).map((r, i) => {
    let makingDisp = '';
    if (showMaking) {
      if (r.material === 'service') makingDisp = '-';
      else {
        const mAmt = r.makingAmount || 0;
        if (r.makingType === 'percent') makingDisp = `${r.makingValue || 0}% (${fmtMoney(mAmt)})`;
        else if (r.makingType === 'pergram') makingDisp = `${fmtMoney(r.makingValue || 0)}/g (${fmtMoney(mAmt)})`;
        else makingDisp = fmtMoney(mAmt);
      }
      if (r.otherChargeAmount) makingDisp += `<br>${escapeHtml(r.otherChargeLabel || (currentLang === 'hi' ? 'अन्य Charge' : 'Other Charge'))}: ${fmtMoney(r.otherChargeAmount)}`;
    }
    return `<tr><td>${i + 1}</td><td style="text-align:left;">${escapeHtml(r.desc)}</td>${isGst ? `<td>${escapeHtml(r.hsn)}</td>` : ''}<td>${r.material === 'service' ? '-' : r.netWt || ''}</td><td>${r.material === 'service' ? '-' : r.rate || ''}</td>${showMaking ? `<td>${makingDisp}</td>` : ''}<td>${fmtMoney(r.amount || 0)}</td></tr>`;
  }).join('');

  const exRows = (record.oldExchange || []).filter((e) => e.weight || e.amount || e.desc);
  const exchangeHtml = exRows.length ? `<div class="ph-title">${currentLang === 'hi' ? 'Old Exchange' : 'Old Exchange'}</div><table><thead><tr><th>${t('th_description')}</th><th>${t('th_weight')}</th><th>${t('th_amount')}</th></tr></thead><tbody>${exRows.map((e) => `<tr><td style="text-align:left;">${escapeHtml(e.desc)}</td><td>${e.weight || ''}</td><td>${fmtMoney(e.amount || 0)}</td></tr>`).join('')}</tbody></table>` : '';

  const payRows = computePaymentRows(record.grandTotal, record.payments);
  const totalPaid = (record.payments || []).reduce((s, p) => s + p.amount, 0);
  const status = computeStatus(record.grandTotal, totalPaid);
  let dueStatusHtml = '', paymentHistoryHtml = '';
  if (record.isDue || record.grandTotal < 0) {
    dueStatusHtml = `<div class="status-line">Status: ${statusBadgeHtml(status)} | ${currentLang === 'hi' ? 'शेष' : 'Remaining'}: ${fmtMoney(Math.abs(status.remaining))}</div>`;
    if (payRows.length) paymentHistoryHtml = `<div class="ph-title">Payment History</div><table><thead><tr><th>#</th><th>${t('date_label')}</th><th>Received</th><th>Balance</th></tr></thead><tbody>${payRows.map((p, i) => `<tr><td>${i + 1}</td><td>${p.date}</td><td>${fmtMoney(p.amount)}</td><td>${fmtMoney(p.balance)}</td></tr>`).join('')}</tbody></table>`;
  }

  const qrBlock = (showQr && record.grandTotal >= 0) ? qrInlineHtmlPlaceholder(opts.qrAmount) : '';
  const bankBlock = (isGst && showBank)
    ? `<div class="bp-foot"><div>BANK DETAILS: ${escapeHtml(shop.bankName || '')}, ${escapeHtml(shop.bankBranch || '')}<br>IFSC: ${escapeHtml(shop.ifsc || '')} | A/c No.: ${escapeHtml(shop.accountNo || '')}</div>${qrBlock}<div style="text-align:right;">For: ${escapeHtml(shop.shopName || '').toUpperCase()}<div class="sign-line"></div></div></div>`
    : `<div class="bp-foot"><div></div>${qrBlock}<div style="text-align:right;">For: ${escapeHtml(shop.shopName || '').toUpperCase()}<div class="sign-line"></div></div></div>`;

  return `<div class="bill-print template-${template}"><div class="copy-banner">__COPY_LABEL__</div>
    <div class="bp-header">
      <div class="bp-topline"><span>${isGst ? 'GSTIN No.: ' + escapeHtml(shop.gstin || '') : ''}</span><span>Mob.: ${escapeHtml(shop.mobile || '')}</span></div>
      <div class="shopname">${escapeHtml(shop.shopName || '')}</div>
      <div class="addr">${escapeHtml(shop.address || '')}</div>
      <div style="font-size:11px;font-weight:700;">${isGst ? 'GST INVOICE' : 'ESTIMATION BILL'}</div>
    </div>
    <div class="bp-meta"><span>${t('invoice_no_label')}: <b>${escapeHtml(record.invoiceNo)}</b>${record.revision > 1 ? ' (Rev.' + record.revision + ')' : ''}</span><span>${t('date_label')}: <b>${record.date}</b></span></div>
    <div style="font-size:11px;">${t('cust_name_label')}: ${escapeHtml(record.custName)} ${record.custMobile ? ' | Mob: ' + escapeHtml(record.custMobile) : ''}</div>
    ${record.custAddress ? `<div style="font-size:11px;">${t('cust_address_label')}: ${escapeHtml(record.custAddress)}</div>` : ''}
    ${isGst ? `<div style="font-size:11px;">${t('buyer_gstin_label')}: ${escapeHtml(record.buyerGstin)} &nbsp; ${t('buyer_pan_label')}: ${escapeHtml(record.buyerPan)}</div>` : ''}
    <table><thead><tr><th>S.No</th><th>${t('th_description')}</th>${isGst ? `<th>${t('th_hsn')}</th>` : ''}<th>${t('th_netwt')}</th><th>${t('th_rate')}</th>${showMaking ? `<th>${t('th_making')}</th>` : ''}<th>${t('th_amount')}</th></tr></thead><tbody>${rowsHtml}</tbody></table>
    ${exchangeHtml}
    <div class="bp-totals">
      <div><span>${t('total_label')}</span><span>${fmtMoney(record.subtotal)}</span></div>
      ${isGst ? `<div><span>${t('cgst_label')} ${record.cgstPct}%</span><span>${fmtMoney(record.cgstAmt)}</span></div><div><span>${t('sgst_label')} ${record.sgstPct}%</span><span>${fmtMoney(record.sgstAmt)}</span></div>` : ''}
      ${record.exchangeTotal > 0 ? `<div class="ex"><span>${t('less_exchange_label')}</span><span>-${fmtMoney(record.exchangeTotal)}</span></div>` : ''}
      ${record.discountAmount > 0 ? `<div class="ex"><span>${t('discount_label')}${record.discountType === 'percent' ? ' (' + record.discountValue + '%)' : ''}</span><span>-${fmtMoney(record.discountAmount)}</span></div>` : ''}
      <div><span>${t('roundoff_label')}</span><span>${fmtMoney(record.roundOff)}</span></div>
      <div class="g"><span>${t('grandtotal_label')}</span><span>${fmtMoney(record.grandTotal)}</span></div>
    </div>
    ${dueStatusHtml}${paymentHistoryHtml}${bankBlock}
  </div>`;
}

/** QR is fetched asynchronously and injected after the HTML is already in
 *  the DOM (preview box or #printArea) — this returns a placeholder slot.
 *  `amount`, when given, is baked into the UPI intent so scanning pre-fills
 *  it (Phase 2 Part G) — ignored for an uploaded static QR image. */
function qrInlineHtmlPlaceholder(amount) {
  const cid = 'qr' + Math.random().toString(36).slice(2, 8);
  setTimeout(async () => {
    const holder = document.getElementById(cid);
    if (!holder) return;
    const dataUri = await callApi(window.api.shop.getQrDataUri(amount));
    if (dataUri) holder.innerHTML = `<img src="${dataUri}"><div>${currentLang === 'hi' ? 'Pay करें' : 'Scan to Pay'}</div>`;
  }, 0);
  return `<div class="qr-inline" id="${cid}"></div>`;
}

/** Builds a record from the in-progress form — shared by the Preview panel
 *  and the Ctrl+P "print whatever's on screen" shortcut (see app.js). */
function getSaleFormRecord() {
  const payload = collectSalePayload();
  payload.subtotal = 0; // display purpose only; buildSaleBillHtml uses record fields directly from a saved doc normally
  const totals = calcTotals();
  return { ...payload, ...totals };
}

async function showSalePreview() {
  const preview = getSaleFormRecord();
  const box = document.getElementById('salePreviewBox');
  box.innerHTML = `<h3>${t('preview_btn')}</h3>` + buildSaleBillHtml(preview).replace('__COPY_LABEL__', 'PREVIEW');
  box.style.display = 'block';
}
