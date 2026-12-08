/**
 * customersTab.js — the "Customers" tab (Phase 2 Part F). List view fetches
 * once per tab-open and filters/sorts client-side (small dataset at this
 * app's scale — see db/services/customerService.js). Detail view reuses
 * existing machinery rather than duplicating it: window.api.sale.addPayment
 * (same call Due tab / Saved Bills use), the reprintX() functions in
 * savedRecords.js (same "set window._reprintTargetId then call" pattern
 * renderRecordsList() already uses), and dueTab.js's copyReminderMessageForRow().
 *
 * `cachedCustomers` is also the data source for attachCustomerAutocomplete()
 * below, which suggests matching customers as the shop types a name/mobile
 * on any bill form — refreshed at app bootstrap (app.js) and whenever this
 * tab's own list is (re)rendered, so it's never more than one of those two
 * events stale.
 */
let cachedCustomers = [];
let currentCustomerMobile = null;
let _customerHistoryById = {};

async function renderCustomersList() {
  cachedCustomers = (await callApi(window.api.customers.list())) || [];
  applyCustomerFilters();
}

/**
 * Suggests matching customers as the shop types into a name or mobile
 * field, on either of the two linked inputs; picking a suggestion fills
 * name+mobile+address together. Mirrors saleBill.js's attachAutocomplete()
 * item-description pattern, but links two fields instead of one and reads
 * cachedCustomers instead of a static item list.
 *
 * Guards against being attached twice to the same input — several of this
 * app's forms re-run their "wire up the fields" step every time the form
 * resets (e.g. every time the Other Bills chooser reopens a form), and a
 * duplicate 'input'/'mousedown' listener would just do the same work
 * twice, harmlessly but wastefully; the dataset flag keeps this a no-op
 * past the first call for a given input.
 */
function attachCustomerAutocomplete(queryInput, listDiv, nameInput, mobileInput, addressInput) {
  if (queryInput.dataset.acCustomerAttached === '1') return;
  queryInput.dataset.acCustomerAttached = '1';

  let items = [];
  let activeIdx = -1;

  function render() {
    if (!items.length) { listDiv.innerHTML = ''; listDiv.style.display = 'none'; return; }
    listDiv.innerHTML = items.map((c, i) => `<div class="ac-item ${i === activeIdx ? 'active' : ''}" data-i="${i}">${escapeHtml(c.name || '(No Name)')}${c.mobile ? ' — ' + escapeHtml(c.mobile) : ''}</div>`).join('');
    listDiv.style.display = 'block';
  }
  function selectActive(idx) {
    const c = items[idx];
    if (!c) return;
    if (c.name) nameInput.value = c.name;
    if (c.mobile) mobileInput.value = c.mobile;
    if (addressInput && c.address) addressInput.value = c.address;
    items = []; activeIdx = -1; render();
  }
  queryInput.addEventListener('input', () => {
    const v = queryInput.value.trim().toLowerCase();
    if (v.length < 2) { items = []; activeIdx = -1; render(); return; }
    items = (cachedCustomers || [])
      .filter((c) => (c.name || '').toLowerCase().includes(v) || (c.mobile || '').includes(v))
      .slice(0, 6);
    activeIdx = items.length ? 0 : -1;
    render();
  });
  queryInput.addEventListener('keydown', (e) => {
    if (listDiv.style.display !== 'block' || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % items.length; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = (activeIdx - 1 + items.length) % items.length; render(); }
    else if (e.key === 'Enter') { if (activeIdx >= 0) { e.preventDefault(); selectActive(activeIdx); } }
    else if (e.key === 'Escape') { items = []; activeIdx = -1; render(); }
  });
  listDiv.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.ac-item');
    if (!el) return;
    selectActive(parseInt(el.dataset.i, 10));
  });
  queryInput.addEventListener('blur', () => {
    setTimeout(() => { items = []; activeIdx = -1; render(); }, 150);
  });
}

/**
 * Single-customer picker (requirement: "referred by" field, a dropdown
 * selecting an existing customer, not free text) — same suggestion-list UX
 * as attachCustomerAutocomplete() above, but fills just one hidden mobile
 * field plus a human-readable display in the visible query input, since
 * this doesn't belong to a bill form with its own name/mobile/address
 * fields to fill. `excludeMobile` keeps a customer from being shown as
 * their own referrer on their own detail card.
 */
function attachReferredByPicker(queryInput, listDiv, hiddenMobileInput, excludeMobile) {
  if (queryInput.dataset.acReferredByAttached === '1') return;
  queryInput.dataset.acReferredByAttached = '1';

  let items = [];
  let activeIdx = -1;

  function render() {
    if (!items.length) { listDiv.innerHTML = ''; listDiv.style.display = 'none'; return; }
    listDiv.innerHTML = items.map((c, i) => `<div class="ac-item ${i === activeIdx ? 'active' : ''}" data-i="${i}">${escapeHtml(c.name || '(No Name)')}${c.mobile ? ' — ' + escapeHtml(c.mobile) : ''}</div>`).join('');
    listDiv.style.display = 'block';
  }
  function selectActive(idx) {
    const c = items[idx];
    if (!c) return;
    queryInput.value = `${c.name || '(No Name)'} — ${c.mobile}`;
    hiddenMobileInput.value = c.mobile;
    items = []; activeIdx = -1; render();
  }
  queryInput.addEventListener('input', () => {
    hiddenMobileInput.value = ''; // typing invalidates a previous selection until a new one is made
    const v = queryInput.value.trim().toLowerCase();
    if (v.length < 2) { items = []; activeIdx = -1; render(); return; }
    items = (cachedCustomers || [])
      .filter((c) => c.mobile !== excludeMobile && ((c.name || '').toLowerCase().includes(v) || (c.mobile || '').includes(v)))
      .slice(0, 6);
    activeIdx = items.length ? 0 : -1;
    render();
  });
  queryInput.addEventListener('keydown', (e) => {
    if (listDiv.style.display !== 'block' || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % items.length; render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = (activeIdx - 1 + items.length) % items.length; render(); }
    else if (e.key === 'Enter') { if (activeIdx >= 0) { e.preventDefault(); selectActive(activeIdx); } }
    else if (e.key === 'Escape') { items = []; activeIdx = -1; render(); }
  });
  listDiv.addEventListener('mousedown', (e) => {
    const el = e.target.closest('.ac-item');
    if (!el) return;
    selectActive(parseInt(el.dataset.i, 10));
  });
  queryInput.addEventListener('blur', () => {
    setTimeout(() => { items = []; activeIdx = -1; render(); }, 150);
  });
}

function applyCustomerFilters() {
  const q = document.getElementById('custSearchBox').value.trim().toLowerCase();
  const dueFilter = document.getElementById('custDueFilter').value;
  const sortBy = document.getElementById('custSortBy').value;
  const fromDate = document.getElementById('custFromDate').value;
  const toDate = document.getElementById('custToDate').value;

  let rows = cachedCustomers.slice();
  if (q) rows = rows.filter((c) => (c.name || '').toLowerCase().includes(q) || (c.mobile || '').includes(q));
  if (dueFilter === 'due') rows = rows.filter((c) => c.currentDue > 0);
  if (dueFilter === 'nodue') rows = rows.filter((c) => !(c.currentDue > 0));
  if (fromDate) rows = rows.filter((c) => c.lastActivityDate && c.lastActivityDate >= fromDate);
  if (toDate) rows = rows.filter((c) => c.lastActivityDate && c.lastActivityDate <= toDate);

  if (sortBy === 'due') rows.sort((a, b) => b.currentDue - a.currentDue);
  else if (sortBy === 'spend') rows.sort((a, b) => b.totalSpent - a.totalSpent);
  else if (sortBy === 'name') rows.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  else rows.sort((a, b) => (b.lastActivityDate || '').localeCompare(a.lastActivityDate || '')); // most recent

  renderCustomersListTable(rows);
}

function renderCustomersListTable(rows) {
  const area = document.getElementById('customersListArea');
  if (!rows.length) { area.innerHTML = `<div class="empty-note">${t('cust_no_customers')}</div>`; return; }
  area.innerHTML = `<table class="data-table"><thead><tr>
      <th>${t('cust_name_label')}</th><th>${t('cust_mobile_label')}</th><th>${t('cust_stat_spend')}</th>
      <th>${t('cust_stat_due')}</th><th>${t('cust_last_activity')}</th>
    </tr></thead><tbody>${rows.map((c) => `
      <tr style="cursor:pointer;" onclick="openCustomerDetail('${c.mobile}')">
        <td style="text-align:left;">${escapeHtml(c.name || '(No Name)')}</td>
        <td>${escapeHtml(c.mobile)}</td>
        <td>${fmtMoney(c.totalSpent)}</td>
        <td style="${c.currentDue > 0 ? 'color:var(--red);font-weight:700;' : ''}">${fmtMoney(c.currentDue)}</td>
        <td>${c.lastActivityDate || '-'}</td>
      </tr>`).join('')}</tbody></table>`;
}

async function openCustomerDetail(mobile) {
  const detail = await callApi(window.api.customers.getDetail(mobile));
  if (!detail) return;
  currentCustomerMobile = mobile;
  document.getElementById('customersListCard').style.display = 'none';
  document.getElementById('customerDetailCard').style.display = 'block';

  document.getElementById('custDetailName').value = detail.customer.name || '';
  document.getElementById('custDetailMobile').value = detail.customer.mobile || '';
  document.getElementById('custDetailAddress').value = detail.customer.address || '';
  document.getElementById('custDetailAltPhone').value = detail.customer.altPhone || '';
  document.getElementById('custDetailCity').value = detail.customer.city || '';
  document.getElementById('custDetailGstin').value = detail.customer.gstin || '';
  document.getElementById('custDetailNotes').value = detail.customer.notes || '';
  document.getElementById('custDetailReferredByMobile').value = detail.customer.referredByMobile || '';
  document.getElementById('custDetailReferredByQuery').value = detail.customer.referredByMobile
    ? `${detail.referredByName || '(No Name)'} — ${detail.customer.referredByMobile}`
    : '';
  attachReferredByPicker(
    document.getElementById('custDetailReferredByQuery'),
    document.getElementById('custDetailReferredByAcList'),
    document.getElementById('custDetailReferredByMobile'),
    mobile
  );

  document.getElementById('custStatSpend').textContent = fmtMoney(detail.stats.totalSpent);
  document.getElementById('custStatDue').textContent = fmtMoney(detail.stats.currentDue);
  document.getElementById('custStatAdvance').textContent = fmtMoney(detail.stats.advanceOutstanding);
  document.getElementById('custStatGold').textContent = (detail.stats.goldFineGrams || 0).toFixed(3) + 'g';
  document.getElementById('custStatCount').textContent = detail.stats.billCount;

  _customerHistoryById = {};
  detail.history.forEach((h) => { _customerHistoryById[h.id] = h; });
  renderCustomerHistoryTable(detail.history);

  const ledger = (await callApi(window.api.customers.getLedger(mobile))) || [];
  renderCustomerLedgerTable(ledger);
}

const LEDGER_TYPE_LABELS = {
  sale_created: 'Sale Bill Created', payment_received: 'Payment Received',
  advance_credit_received: 'Advance Payment', order_advance: 'Order Advance',
  order_finalized: 'Order Finalized', gold_advance_deposit: 'Gold Deposited',
  gold_advance_netted: 'Gold Netted (used)', opening_balance: 'Opening Balance',
  waived: 'Waived (No Payment Due)', reversal: 'Correction / Reversal'
};

/** Legacy paper-invoice references (requirement #7) ride on the opening
 *  cash entry itself (see ledgerService.recordLegacyOpeningBalance) rather
 *  than getting their own ledger rows — surfaced inline in the Note cell
 *  so a shop owner can see exactly which old paper bills a legacy opening
 *  due is made up of, without a separate lookup. */
function legacyRefsSummary(e) {
  if (!e.legacyRefs || !e.legacyRefs.length) return '';
  return e.legacyRefs.map((r) => `${escapeHtml(r.invoiceNo || '?')} (${fmtMoney(r.amount)}${r.date ? ', ' + r.date : ''})`).join('; ');
}

function renderCustomerLedgerTable(entries) {
  const area = document.getElementById('customerLedgerArea');
  if (!entries.length) { area.innerHTML = `<div class="empty-note">${t('cust_no_ledger')}</div>`; return; }
  area.innerHTML = `<table class="data-table"><thead><tr>
      <th>${t('date_label')}</th><th>${t('cust_ledger_type_col')}</th><th>Invoice</th>
      <th>${t('cust_ledger_cash_delta_col')}</th><th>${t('cust_ledger_cash_balance_col')}</th>
      <th>${t('cust_ledger_gold_delta_col')}</th><th>${t('cust_ledger_gold_balance_col')}</th><th>Note</th><th></th>
    </tr></thead><tbody>${entries.map((e) => {
      const legacy = legacyRefsSummary(e);
      const noteText = [e.note, legacy ? (t('cust_legacy_refs_label') + ': ' + legacy) : ''].filter(Boolean).join(' — ');
      const reverseBtn = e.type === 'reversal' ? '-' : `<button type="button" class="btn btn-outline btn-sm" onclick="reverseLedgerEntry('${e._id}')" data-i18n="cust_reverse_btn">Reverse</button>`;
      return `
      <tr>
        <td>${e.date}</td>
        <td>${LEDGER_TYPE_LABELS[e.type] || e.type}</td>
        <td>${escapeHtml(e.relatedInvoiceNo || '-')}</td>
        <td style="${e.cashDelta > 0 ? 'color:var(--red);' : e.cashDelta < 0 ? 'color:var(--green);' : ''}">${e.cashDelta ? fmtMoney(e.cashDelta) : '-'}</td>
        <td>${fmtMoney(e.cashBalanceAfter)}</td>
        <td style="${e.goldFineDelta > 0 ? 'color:var(--green);' : e.goldFineDelta < 0 ? 'color:var(--red);' : ''}">${e.goldFineDelta ? e.goldFineDelta.toFixed(3) + 'g' : '-'}</td>
        <td>${e.goldBalanceAfter.toFixed(3)}g</td>
        <td>${noteText}</td>
        <td>${reverseBtn}</td>
      </tr>`;
    }).join('')}</tbody></table>`;
}

function closeCustomerDetail() {
  document.getElementById('customerDetailCard').style.display = 'none';
  document.getElementById('customersListCard').style.display = 'block';
  currentCustomerMobile = null;
}

/** Adds an offsetting entry rather than truly deleting — the ledger stays
 *  a permanent audit trail (see ledgerService.reverseEntry()); the mistake
 *  still shows in history, just cancelled out in the running balance. */
async function reverseLedgerEntry(entryId) {
  if (!confirm(currentLang === 'hi' ? 'इस entry को reverse करें? इसका उल्टा entry जुड़ जाएगा।' : 'Reverse this entry? An offsetting entry will be added.')) return;
  const result = await callApi(window.api.ledger.reverseEntry(entryId), currentLang === 'hi' ? 'Reverse नहीं हो पाया' : 'Could not reverse');
  if (result) {
    toast(currentLang === 'hi' ? 'Entry reverse हो गई' : 'Entry reversed');
    openCustomerDetail(currentCustomerMobile);
  }
}

/** Blocked server-side (with a clear error) if the customer still has any
 *  bills/orders/etc. — see customerService.deleteCustomer(). */
async function deleteCurrentCustomer() {
  if (!currentCustomerMobile) return;
  if (!confirm(currentLang === 'hi' ? 'क्या आप वाकई इस customer को delete करना चाहते हैं?' : 'Are you sure you want to delete this customer?')) return;
  const result = await callApi(window.api.customers.delete(currentCustomerMobile), currentLang === 'hi' ? 'Delete नहीं हो पाया' : 'Could not delete');
  if (result) {
    toast(currentLang === 'hi' ? 'Customer delete हो गया' : 'Customer deleted');
    closeCustomerDetail();
    renderCustomersList();
  }
}

async function saveCustomerProfile() {
  if (!currentCustomerMobile) return;
  const profile = {
    name: document.getElementById('custDetailName').value,
    address: document.getElementById('custDetailAddress').value,
    altPhone: document.getElementById('custDetailAltPhone').value,
    city: document.getElementById('custDetailCity').value,
    gstin: document.getElementById('custDetailGstin').value,
    notes: document.getElementById('custDetailNotes').value,
    referredByMobile: document.getElementById('custDetailReferredByMobile').value
  };
  const updated = await callApi(window.api.customers.updateProfile(currentCustomerMobile, profile), 'Save failed');
  if (updated) { toast(currentLang === 'hi' ? 'Profile Save हो गई' : 'Profile saved'); }
}

const CUSTOMER_HISTORY_TYPE_LABELS = { sale: 'Sale', advance: 'Advance', order: 'Order', oldsale: 'Old Sale', jobcard: 'Job Card' };
const CUSTOMER_HISTORY_REPRINTERS = { sale: reprintSale, advance: reprintAdvance, order: reprintOrder, oldsale: reprintOsr, jobcard: reprintJob };

/** Non-sale record types don't have due/partial tracking in the data model,
 *  so their "View" is just the existing print-preview HTML for that type,
 *  reused via the shared read-only modal path (see openReadOnlyPreview()
 *  in invoiceModal.js). Mirrors the get()/buildXHtml() pairs already used
 *  by reprintX() above. */
const CUSTOMER_HISTORY_READONLY_VIEWERS = {
  advance: { get: (id) => window.api.advance.get(id), build: buildAdvanceHtml },
  oldsale: { get: (id) => window.api.oldsale.get(id), build: buildOsrHtml },
  jobcard: { get: (id) => window.api.jobcard.get(id), build: buildJobHtml }
};

/** Sale bills get the full payment-tracking modal; Orders get their own
 *  stage-aware lifecycle modal (see openOrderLifecycleModal() in
 *  invoiceModal.js — estimation/booked/completed each have a very
 *  different action set); the other 3 types don't have comparable
 *  due/partial or stage tracking, so their "View" is just the existing
 *  print-preview HTML, reused as-is. */
async function viewCustomerHistoryRow(id) {
  const h = _customerHistoryById[id];
  if (!h) return;
  if (h.recordType === 'sale') { await openInvoiceModal(id); return; }
  if (h.recordType === 'order') { await openOrderLifecycleModal(id); return; }
  const viewer = CUSTOMER_HISTORY_READONLY_VIEWERS[h.recordType];
  if (!viewer) return;
  const r = await callApi(viewer.get(id));
  if (!r) return;
  openReadOnlyPreview(viewer.build(r));
}

function renderCustomerHistoryTable(history) {
  const area = document.getElementById('customerHistoryArea');
  if (!history.length) { area.innerHTML = `<div class="empty-note">${t('cust_no_history')}</div>`; return; }
  area.innerHTML = `<table class="data-table"><thead><tr>
      <th>Type</th><th>Invoice</th><th>Date</th><th>Amount</th><th>Status</th><th></th><th>Print</th>
      <th>${t('add_payment_btn')}</th><th>Reminder</th>
    </tr></thead><tbody>${history.map(customerHistoryRowHtml).join('')}</tbody></table>`;
}

/** Sale bills' `status` is a payment status (due/partial/paid/...) — reuse
 *  statusBadgeHtml(). Job Cards' `status` is a completely different thing
 *  (pending/ready/delivered) — reuse the existing .job-status style
 *  instead. Other types don't carry a status at all. */
function customerHistoryStatusHtml(h) {
  if (h.recordType === 'sale' && h.status) return statusBadgeHtml({ kind: h.status });
  if (h.recordType === 'jobcard' && h.status) return `<span class="job-status ${h.status}">${h.status}</span>`;
  if (h.recordType === 'order' && h.stage) return `<span class="job-status ${h.stage === 'completed' ? 'delivered' : h.stage === 'booked' ? 'ready' : 'pending'}">${h.stage}</span>`;
  return '-';
}

function customerHistoryRowHtml(h) {
  const dateId = `custPayDate_${h.id}`;
  const amtId = `custPayAmt_${h.id}`;
  const isDueSale = h.recordType === 'sale' && (h.status === 'due' || h.status === 'partial');
  return `<tr>
    <td>${CUSTOMER_HISTORY_TYPE_LABELS[h.recordType] || h.recordType}</td>
    <td>${escapeHtml(h.invoiceNo)}</td>
    <td>${h.date}</td>
    <td>${fmtMoney(h.amount)}</td>
    <td>${customerHistoryStatusHtml(h)}</td>
    <td>
      <div style="display:flex;gap:4px;">
        <button type="button" class="btn btn-outline btn-sm" onclick="viewCustomerHistoryRow('${h.id}')">${t('view_btn')}</button>
        ${['advance', 'oldsale', 'jobcard'].includes(h.recordType) ? `<button type="button" class="btn btn-outline btn-sm" onclick="markHistoryRowNoPaymentRequired('${h.id}')" title="${t('mark_no_payment_btn')}">✓</button>` : ''}
      </div>
    </td>
    <td>
      <div style="display:flex;gap:4px;">
        <button type="button" class="btn btn-outline btn-sm" onclick="reprintFromCustomerHistory('${h.id}',1)">${t('print_1_btn')}</button>
      </div>
    </td>
    <td>${isDueSale ? `
      <div class="payment-row" style="margin:0;flex-wrap:nowrap;">
        <input type="date" id="${dateId}" style="width:118px;">
        <input type="number" id="${amtId}" placeholder="Amt" style="width:70px;">
        <button type="button" class="btn btn-outline btn-sm" onclick="addCustomerHistoryPayment('${h.id}','${dateId}','${amtId}')">+</button>
      </div>` : '-'}
    </td>
    <td>${isDueSale ? `
      <div style="display:flex;gap:4px;">
        <button type="button" class="btn btn-outline btn-sm" onclick="copyReminderForHistoryRow('${h.id}','hi')">Copy (HI)</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="copyReminderForHistoryRow('${h.id}','en')">Copy (EN)</button>
      </div>` : '-'}
    </td>
  </tr>`;
}

/** "Mark Completed — No Payment Due" (Part D) for the 3 types that don't
 *  have their own modal with the action built in (Sale/Order have it inside
 *  their own modals — see invoiceModal.js). */
const NO_PAYMENT_REQUIRED_APIS = {
  advance: (id) => window.api.advance.markNoPaymentRequired(id),
  oldsale: (id) => window.api.oldsale.markNoPaymentRequired(id),
  jobcard: (id) => window.api.jobcard.markNoPaymentRequired(id)
};
async function markHistoryRowNoPaymentRequired(id) {
  const h = _customerHistoryById[id];
  if (!h) return;
  const apiCall = NO_PAYMENT_REQUIRED_APIS[h.recordType];
  if (!apiCall) return;
  const updated = await callApi(apiCall(id), currentLang === 'hi' ? 'नहीं हो पाया' : 'Could not update');
  if (updated) {
    toast(currentLang === 'hi' ? 'Closed — No Payment Due' : 'Closed — No Payment Due');
    openCustomerDetail(currentCustomerMobile);
  }
}

/** Mirrors renderRecordsList()'s own "set window._reprintTargetId then call
 *  reprintX()" pattern in savedRecords.js, rather than duplicating it. */
function reprintFromCustomerHistory(id, copies) {
  const h = _customerHistoryById[id];
  if (!h) return;
  window._reprintTargetId = id;
  CUSTOMER_HISTORY_REPRINTERS[h.recordType]?.(copies);
}

async function addCustomerHistoryPayment(id, dateId, amtId) {
  const d = document.getElementById(dateId).value;
  const a = parseFloat(document.getElementById(amtId).value);
  if (!d || !a || a <= 0) { toast(currentLang === 'hi' ? 'सही Date/Amount डालें' : 'Enter a valid date/amount', true); return; }
  const updated = await callApi(window.api.sale.addPayment(id, { date: d, amount: a }), currentLang === 'hi' ? 'Payment add नहीं हो पाई' : 'Could not add payment');
  if (updated) { toast(currentLang === 'hi' ? 'Payment जोड़ी गई' : 'Payment added'); openCustomerDetail(currentCustomerMobile); }
}

/** Customer detail page's "Add Payment" — a general amount that gets
 *  distributed across the customer's open bills oldest-first (FIFO), via
 *  customerService.allocatePaymentFIFO(). Overpaying total outstanding is
 *  rejected by the backend with a clear error, same safety rule as a
 *  single-bill payment. */
async function submitFifoPayment() {
  if (!currentCustomerMobile) return;
  const amount = parseFloat(document.getElementById('custFifoAmount').value);
  const mode = document.getElementById('custFifoMode').value;
  if (!amount || amount <= 0) { toast(currentLang === 'hi' ? 'सही Amount डालें' : 'Enter a valid amount', true); return; }
  const result = await callApi(
    window.api.customers.allocatePayment(currentCustomerMobile, { amount, date: todayStr(), mode }),
    currentLang === 'hi' ? 'Payment allocate नहीं हो पाई' : 'Could not allocate payment'
  );
  if (result) {
    const summary = result.breakdown.map((b) => `${b.invoiceNo}: ${fmtMoney(b.applied)}`).join(', ');
    toast((currentLang === 'hi' ? 'Payment जोड़ी गई — ' : 'Payment applied — ') + summary);
    document.getElementById('custFifoAmount').value = '';
    openCustomerDetail(currentCustomerMobile);
  }
}

async function copyReminderForHistoryRow(id, lang) {
  const h = _customerHistoryById[id];
  if (!h) return;
  const row = { custName: document.getElementById('custDetailName').value, invoiceNo: h.invoiceNo, remaining: h.remaining };
  await copyReminderMessageForRow(row, lang);
}

/**
 * "+ Add Customer" modal (requirement #6/#7) — the only manual customer
 * entry point in the app (every other path auto-creates via upsertFromBill
 * on first bill). Reuses the .invoice-modal-* shell already built for the
 * Invoice View modal (renderer/js/invoiceModal.js) for visual consistency —
 * same open/close pattern, different body content.
 *
 * The "Opening Balance" section is optional and only used when onboarding
 * a customer who already has paper-era due/gold history — its legacy
 * invoice-reference rows are a plain repeatable-row list, add/remove by
 * index, matching this app's existing repeatable-row forms (Old Sale
 * Receipt's item rows, Advance Booking's payment rows).
 */
let _legacyRefRowCount = 0;

function openAddCustomerModal() {
  _legacyRefRowCount = 0;
  document.getElementById('addCustomerModalBody').innerHTML = `
    <h2 style="margin:0 0 14px;font-size:16px;color:var(--navy);" data-i18n="add_customer_title">Add Customer</h2>
    <div class="field-row">
      <div class="field"><label data-i18n="cust_name_label">Customer Name</label><input type="text" id="newCustName" class="titlecase-in"></div>
      <div class="field"><label data-i18n="cust_mobile_label">Mobile</label><input type="text" id="newCustMobile"></div>
      <div class="field" style="flex:2;"><label data-i18n="cust_address_label">Address</label><input type="text" id="newCustAddress"></div>
    </div>
    <div class="field-row">
      <div class="field"><label data-i18n="cust_altphone_label">Alt. Phone</label><input type="text" id="newCustAltPhone"></div>
      <div class="field"><label data-i18n="cust_city_label">City</label><input type="text" id="newCustCity"></div>
      <div class="field"><label data-i18n="cust_gstin_label">GSTIN</label><input type="text" id="newCustGstin"></div>
    </div>
    <div class="field-row">
      <div class="field" style="flex:2;"><label data-i18n="cust_notes_label">Notes</label><input type="text" id="newCustNotes"></div>
      <div class="field" style="flex:2;position:relative;">
        <label data-i18n="cust_referred_by_label">Referred By</label>
        <div class="ac-wrap">
          <input type="text" id="newCustReferredByQuery" placeholder="Search customer by name/mobile...">
          <div class="ac-list" id="newCustReferredByAcList"></div>
        </div>
        <input type="hidden" id="newCustReferredByMobile">
      </div>
    </div>

    <h3 style="font-size:13px;color:var(--navy);margin:16px 0 8px;" data-i18n="cust_opening_balance_title">Opening Balance (migrating from paper records — optional)</h3>
    <div class="field-row">
      <div class="field"><label data-i18n="cust_opening_cash_label">Opening Cash Due</label><input type="number" id="newCustOpeningCash" placeholder="0"></div>
      <div class="field"><label data-i18n="cust_opening_asof_label">As of Date</label><input type="date" id="newCustOpeningCashDate" value="${todayStr()}"></div>
      <div class="field"><label data-i18n="cust_opening_gold_label">Opening Gold (fine g)</label><input type="number" id="newCustOpeningGold" placeholder="0" step="0.001"></div>
      <div class="field"><label data-i18n="cust_opening_asof_label">As of Date</label><input type="date" id="newCustOpeningGoldDate" value="${todayStr()}"></div>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;margin-top:10px;">
      <label style="font-weight:600;font-size:12.5px;" data-i18n="cust_legacy_refs_label">Old Paper Invoice References</label>
      <button type="button" class="btn btn-outline btn-sm" onclick="addLegacyRefRow()" data-i18n="add_row_btn">+ Add Row</button>
    </div>
    <table class="data-table" id="legacyRefsTable"><thead><tr>
        <th>Invoice No.</th><th>${t('date_label')}</th><th>${t('th_amount')}</th><th>Note</th><th></th>
      </tr></thead><tbody id="legacyRefsBody"></tbody></table>

    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:16px;">
      <button type="button" class="btn btn-outline" onclick="closeAddCustomerModal()" data-i18n="back_btn">Back</button>
      <button type="button" class="btn btn-primary" onclick="submitAddCustomer()" data-i18n="save_btn">Save</button>
    </div>
  `;
  applyLang();
  attachReferredByPicker(
    document.getElementById('newCustReferredByQuery'),
    document.getElementById('newCustReferredByAcList'),
    document.getElementById('newCustReferredByMobile'),
    null
  );
  document.getElementById('addCustomerModal').classList.add('open');
}

function closeAddCustomerModal() {
  document.getElementById('addCustomerModal').classList.remove('open');
}
document.getElementById('addCustomerModalClose')?.addEventListener('click', closeAddCustomerModal);
document.getElementById('addCustomerModal')?.addEventListener('click', (e) => {
  if (e.target.id === 'addCustomerModal') closeAddCustomerModal();
});

function addLegacyRefRow() {
  const i = _legacyRefRowCount++;
  const row = document.createElement('tr');
  row.id = `legacyRefRow_${i}`;
  row.innerHTML = `
    <td><input type="text" id="legacyRefInvoice_${i}" style="width:100%;"></td>
    <td><input type="date" id="legacyRefDate_${i}" style="width:100%;"></td>
    <td><input type="number" id="legacyRefAmount_${i}" style="width:100%;"></td>
    <td><input type="text" id="legacyRefNote_${i}" style="width:100%;"></td>
    <td><button type="button" class="btn btn-outline btn-sm" onclick="document.getElementById('legacyRefRow_${i}').remove()">&times;</button></td>
  `;
  document.getElementById('legacyRefsBody').appendChild(row);
}

async function submitAddCustomer() {
  const mobile = document.getElementById('newCustMobile').value.trim();
  if (!mobile) { toast(currentLang === 'hi' ? 'Mobile number ज़रूरी है' : 'Mobile number is required', true); return; }

  const legacyRefs = [];
  for (let i = 0; i < _legacyRefRowCount; i++) {
    const row = document.getElementById(`legacyRefRow_${i}`);
    if (!row) continue; // removed by the user
    const invoiceNo = document.getElementById(`legacyRefInvoice_${i}`).value.trim();
    const date = document.getElementById(`legacyRefDate_${i}`).value;
    const amount = parseFloat(document.getElementById(`legacyRefAmount_${i}`).value) || 0;
    const note = document.getElementById(`legacyRefNote_${i}`).value.trim();
    if (invoiceNo || amount) legacyRefs.push({ invoiceNo, date, amount, note });
  }

  const payload = {
    mobile,
    name: document.getElementById('newCustName').value,
    address: document.getElementById('newCustAddress').value,
    altPhone: document.getElementById('newCustAltPhone').value,
    city: document.getElementById('newCustCity').value,
    gstin: document.getElementById('newCustGstin').value,
    notes: document.getElementById('newCustNotes').value,
    referredByMobile: document.getElementById('newCustReferredByMobile').value,
    openingBalance: {
      cashAmount: parseFloat(document.getElementById('newCustOpeningCash').value) || 0,
      cashAsOfDate: document.getElementById('newCustOpeningCashDate').value,
      goldGrams: parseFloat(document.getElementById('newCustOpeningGold').value) || 0,
      goldAsOfDate: document.getElementById('newCustOpeningGoldDate').value,
      legacyRefs
    }
  };

  const created = await callApi(window.api.customers.create(payload), currentLang === 'hi' ? 'Customer add नहीं हो पाया' : 'Could not add customer');
  if (created) {
    toast(currentLang === 'hi' ? 'Customer जोड़ा गया' : 'Customer added');
    closeAddCustomerModal();
    renderCustomersList();
  }
}
