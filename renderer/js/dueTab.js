/**
 * dueTab.js — the "Due" tab (Phase 2 Part E). Three sub-views (By Bill /
 * By Customer / Overdue) built on top of db/services/reportService.js's
 * existing dueByBill()/dueByCustomer(), plus the new overdueByBill()/
 * dueSummaryTotals(). Every bill row also gets an inline quick "Add
 * Payment" (same shape as the Saved Bills due-box) and two "Copy
 * Reminder" buttons — one per language, since the shop may want to
 * message a customer in a language different from the app's current UI
 * language.
 */
let currentDueView = 'byBill';
let _dueRowsById = {};

function switchDueView(name) {
  currentDueView = name;
  document.querySelectorAll('#dueSubnav button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  renderDueTab();
}

async function renderDueTab() {
  const totals = await callApi(window.api.reports.dueSummaryTotals());
  if (totals) {
    document.getElementById('dueTotalOutstanding').textContent = fmtMoney(totals.totalOutstanding);
    document.getElementById('dueThisMonthNew').textContent = fmtMoney(totals.thisMonthNewDue);
    document.getElementById('dueThisMonthCollected').textContent = fmtMoney(totals.thisMonthCollected);
  }

  const area = document.getElementById('dueArea');
  area.innerHTML = `<div class="empty-note">Loading...</div>`;
  _dueRowsById = {};

  if (currentDueView === 'byBill') {
    const rows = (await callApi(window.api.reports.dueByBill())) || [];
    indexDueRows(rows);
    area.innerHTML = rows.length ? dueBillTableHtml(rows) : `<div class="empty-note">${t('due_no_bills')}</div>`;
  } else if (currentDueView === 'overdue') {
    const rows = (await callApi(window.api.reports.overdueByBill())) || [];
    indexDueRows(rows);
    area.innerHTML = rows.length ? dueBillTableHtml(rows, true) : `<div class="empty-note">${t('due_no_overdue')}</div>`;
  } else if (currentDueView === 'byCustomer') {
    const groups = (await callApi(window.api.reports.dueByCustomer())) || [];
    groups.forEach((g) => indexDueRows(g.bills));
    area.innerHTML = groups.length ? dueCustomerGroupsHtml(groups) : `<div class="empty-note">${t('due_no_customers')}</div>`;
  }
}

function indexDueRows(rows) {
  rows.forEach((r) => { _dueRowsById[r.id] = r; });
}

function dueBillTableHtml(rows, showDaysOverdue) {
  return `<table class="data-table"><thead><tr>
      <th>Type</th><th>Invoice</th><th>Date</th><th>Customer</th><th>Mobile</th><th>Grand Total</th><th>Paid</th><th>Remaining</th>
      <th>${t('expected_by_col')}</th>${showDaysOverdue ? `<th>${t('days_overdue_label')}</th>` : ''}<th>Status</th>
      <th></th><th>${t('add_payment_btn')}</th><th>Reminder</th>
    </tr></thead><tbody>${rows.map((r) => dueBillRowHtml(r, showDaysOverdue)).join('')}</tbody></table>`;
}

function dueBillRowHtml(r, showDaysOverdue) {
  const dateId = `dueDate_${r.id}`;
  const amtId = `dueAmt_${r.id}`;
  const isOrder = r.recordType === 'order';
  const daysOverdue = r.expectedPaymentDate ? Math.max(0, Math.round((new Date(todayStr()) - new Date(r.expectedPaymentDate)) / 86400000)) : 0;
  return `<tr>
    <td>${isOrder ? 'Order' : 'Sale'}</td>
    <td>${escapeHtml(r.invoiceNo)}</td>
    <td>${r.date}</td>
    <td>${escapeHtml(r.custName)}</td>
    <td>${escapeHtml(r.custMobile || '')}</td>
    <td>${fmtMoney(r.grandTotal)}</td>
    <td>${fmtMoney(r.totalPaid)}</td>
    <td>${fmtMoney(r.remaining)}</td>
    <td>${r.expectedPaymentDate || '-'}</td>
    ${showDaysOverdue ? `<td>${daysOverdue}</td>` : ''}
    <td>${statusBadgeHtml({ kind: r.status })}</td>
    <td><button type="button" class="btn btn-outline btn-sm" onclick="${isOrder ? `openOrderLifecycleModal('${r.id}')` : `openInvoiceModal('${r.id}')`}">${t('view_btn')}</button></td>
    <td>${isOrder ? '-' : `
      <div class="payment-row" style="margin:0;flex-wrap:nowrap;">
        <input type="date" id="${dateId}" style="width:118px;">
        <input type="number" id="${amtId}" placeholder="Amt" style="width:70px;">
        <button type="button" class="btn btn-outline btn-sm" onclick="addDuePayment('${r.id}','${dateId}','${amtId}')">+</button>
      </div>`}
    </td>
    <td>
      <div style="display:flex;gap:4px;flex-wrap:nowrap;">
        <button type="button" class="btn btn-outline btn-sm" onclick="copyReminderMessage('${r.id}','hi')">Copy (HI)</button>
        <button type="button" class="btn btn-outline btn-sm" onclick="copyReminderMessage('${r.id}','en')">Copy (EN)</button>
      </div>
    </td>
  </tr>`;
}

function dueCustomerGroupsHtml(groups) {
  return groups.map((c) => `
    <div class="card">
      <div style="display:flex;justify-content:space-between;align-items:center;">
        <div><b>${escapeHtml(c.custName)}</b> ${c.custMobile ? '(' + escapeHtml(c.custMobile) + ')' : ''}</div>
        <div style="font-weight:800;color:var(--red);">${fmtMoney(c.totalRemaining)}</div>
      </div>
      ${dueBillTableHtml(c.bills)}
    </div>`).join('');
}

async function addDuePayment(id, dateId, amtId) {
  const d = document.getElementById(dateId).value;
  const a = parseFloat(document.getElementById(amtId).value);
  if (!d || !a || a <= 0) { toast(currentLang === 'hi' ? 'सही Date/Amount डालें' : 'Enter a valid date/amount', true); return; }
  const updated = await callApi(window.api.sale.addPayment(id, { date: d, amount: a }), currentLang === 'hi' ? 'Payment add नहीं हो पाई' : 'Could not add payment');
  if (updated) { toast(currentLang === 'hi' ? 'Payment जोड़ी गई' : 'Payment added'); renderDueTab(); }
}

/** Polite, warm reminder message — works for any shop on the platform since
 *  the shop name is pulled from cachedShopConfig, never hardcoded. */
function buildReminderMessage(row, lang) {
  const shopName = cachedShopConfig?.shopName || '';
  const amount = fmtMoney(Math.abs(row.remaining));
  if (lang === 'hi') {
    return `नमस्ते ${row.custName || ''} जी, आपका ${shopName} में Invoice ${row.invoiceNo} के लिए ${amount} का भुगतान बाकी है। जब भी आपके लिए सुविधाजनक हो, कृपया भुगतान कर दें। धन्यवाद! — ${shopName}`;
  }
  return `Hello ${row.custName || ''}, a friendly reminder that ${amount} is pending for Invoice ${row.invoiceNo} at ${shopName}. Please pay at your convenience. Thank you! — ${shopName}`;
}

/** The actual clipboard action, taking a row directly — reused by
 *  customersTab.js's detail view so the message-building + copy + toast
 *  logic exists in exactly one place. */
async function copyReminderMessageForRow(row, lang) {
  const message = buildReminderMessage(row, lang);
  try {
    await navigator.clipboard.writeText(message);
    toast(t('reminder_copied_toast'));
  } catch (e) {
    toast(currentLang === 'hi' ? 'Copy नहीं हो पाया' : 'Copy failed', true);
  }
}

/** Due tab's own onclick entry point — looks the row up by id from the
 *  currently-rendered view (see indexDueRows). */
async function copyReminderMessage(id, lang) {
  const row = _dueRowsById[id];
  if (row) await copyReminderMessageForRow(row, lang);
}
