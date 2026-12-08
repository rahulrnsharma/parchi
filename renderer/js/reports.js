/**
 * reports.js — the "Reports" tab, deliberately separate from the main
 * dashboard. Sub-tabs: Sales Summary, Advance Outstanding, Pending Job
 * Cards. (Due — By Bill / By Customer moved to the dedicated Due tab,
 * see renderer/js/dueTab.js.)
 */
let currentReport = 'salesSummary';

function switchReport(name) {
  currentReport = name;
  document.querySelectorAll('#reportSubnav button').forEach((b) => b.classList.toggle('active', b.dataset.report === name));
  renderReport();
}

async function renderReport() {
  const area = document.getElementById('reportArea');
  area.innerHTML = `<div class="empty-note">Loading...</div>`;

  if (currentReport === 'salesSummary') {
    area.innerHTML = `
      <div class="field-row">
        <div class="field"><label>${currentLang === 'hi' ? 'From Date' : 'From Date'}</label><input type="date" id="salesFromDate"></div>
        <div class="field"><label>${currentLang === 'hi' ? 'To Date' : 'To Date'}</label><input type="date" id="salesToDate"></div>
        <div class="field" style="display:flex;align-items:flex-end;"><button class="btn btn-primary" onclick="loadSalesSummary()">${currentLang === 'hi' ? 'लाओ' : 'Load'}</button></div>
      </div>
      <div id="salesSummaryResult"></div>`;
  }

  if (currentReport === 'advanceOutstanding') {
    const rows = (await callApi(window.api.reports.advanceOutstanding())) || [];
    area.innerHTML = rows.length
      ? `<table class="data-table"><thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Item</th><th>Total Advance</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${escapeHtml(r.invoiceNo)}</td><td>${r.date}</td><td>${escapeHtml(r.custName)}</td><td>${escapeHtml(r.itemDesc)}</td><td>${fmtMoney(r.totalAdvance)}</td></tr>`).join('')}</tbody></table>`
      : `<div class="empty-note">${currentLang === 'hi' ? 'कोई advance booking नहीं है' : 'No advance bookings'}</div>`;
  }

  if (currentReport === 'pendingJobs') {
    const rows = (await callApi(window.api.reports.pendingJobCards())) || [];
    area.innerHTML = rows.length
      ? `<table class="data-table"><thead><tr><th>Job No</th><th>Received</th><th>Expected</th><th>Customer</th><th>Item</th><th>Status</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${escapeHtml(r.invoiceNo)}</td><td>${r.dateReceived}</td><td>${r.dateExpected || '-'}</td><td>${escapeHtml(r.custName)}</td><td>${escapeHtml(r.itemDesc)}</td><td><span class="job-status ${r.status}">${r.status}</span></td></tr>`).join('')}</tbody></table>`
      : `<div class="empty-note">${currentLang === 'hi' ? 'कोई pending job नहीं है' : 'No pending jobs'}</div>`;
  }

  if (currentReport === 'monthlyStatement') {
    const today = todayStr();
    const monthStart = today.slice(0, 8) + '01';
    area.innerHTML = `
      <div class="field-row">
        <div class="field"><label>${currentLang === 'hi' ? 'From Date' : 'From Date'}</label><input type="date" id="stmtFromDate" value="${monthStart}"></div>
        <div class="field"><label>${currentLang === 'hi' ? 'To Date' : 'To Date'}</label><input type="date" id="stmtToDate" value="${today}"></div>
        <div class="field" style="flex:2;position:relative;">
          <label data-i18n="cust_name_label">Customer (leave blank for all)</label>
          <div class="ac-wrap"><input type="text" id="stmtCustQuery" placeholder="Search customer by name/mobile..."><div class="ac-list" id="stmtCustAcList"></div></div>
          <input type="hidden" id="stmtCustMobile">
        </div>
        <div class="field" style="display:flex;align-items:flex-end;"><button class="btn btn-primary" onclick="loadMonthlyStatement()">${currentLang === 'hi' ? 'लाओ' : 'Load'}</button></div>
      </div>
      <div id="monthlyStatementResult"></div>`;
    attachReferredByPicker(document.getElementById('stmtCustQuery'), document.getElementById('stmtCustAcList'), document.getElementById('stmtCustMobile'), null);
  }
}

function monthlyStatementTableHtml(stmt) {
  return `
    <div class="report-grid" style="margin-top:12px;">
      <div class="report-tile"><div class="num">${fmtMoney(stmt.openingCashDue)}</div><div class="label">${currentLang === 'hi' ? 'Opening Cash Due' : 'Opening Cash Due'}</div></div>
      <div class="report-tile"><div class="num">${stmt.openingGoldFineGrams.toFixed(3)}g</div><div class="label">${currentLang === 'hi' ? 'Opening Gold' : 'Opening Gold'}</div></div>
      <div class="report-tile"><div class="num">${fmtMoney(stmt.closingCashDue)}</div><div class="label">${currentLang === 'hi' ? 'Closing Cash Due' : 'Closing Cash Due'}</div></div>
      <div class="report-tile"><div class="num">${stmt.closingGoldFineGrams.toFixed(3)}g</div><div class="label">${currentLang === 'hi' ? 'Closing Gold' : 'Closing Gold'}</div></div>
    </div>
    ${stmt.entries.length ? `<table class="data-table"><thead><tr>
        <th>${t('date_label')}</th><th>Type</th><th>Invoice</th><th>Cash</th><th>Cash Balance</th><th>Gold</th><th>Gold Balance</th>
      </tr></thead><tbody>${stmt.entries.map((e) => `<tr>
        <td>${e.date}</td><td>${LEDGER_TYPE_LABELS[e.type] || e.type}</td><td>${escapeHtml(e.relatedInvoiceNo || '-')}</td>
        <td>${e.cashDelta ? fmtMoney(e.cashDelta) : '-'}</td><td>${fmtMoney(e.cashBalanceAfter)}</td>
        <td>${e.goldFineDelta ? e.goldFineDelta.toFixed(3) + 'g' : '-'}</td><td>${e.goldBalanceAfter.toFixed(3)}g</td>
      </tr>`).join('')}</tbody></table>` : `<div class="empty-note">${currentLang === 'hi' ? 'इस अवधि में कोई लेन-देन नहीं' : 'No transactions in this range'}</div>`}`;
}

async function loadMonthlyStatement() {
  const from = document.getElementById('stmtFromDate').value;
  const to = document.getElementById('stmtToDate').value;
  const mobile = document.getElementById('stmtCustMobile').value;
  const resultEl = document.getElementById('monthlyStatementResult');

  if (mobile) {
    const stmt = await callApi(window.api.reports.monthlyStatement(mobile, from, to));
    if (!stmt) return;
    resultEl.innerHTML = monthlyStatementTableHtml(stmt);
  } else {
    const all = (await callApi(window.api.reports.allCustomersMonthlyStatement(from, to))) || [];
    resultEl.innerHTML = all.length
      ? all.map((s) => `<h3 style="font-size:13px;color:var(--navy);margin:14px 0 6px;">${escapeHtml(s.customerMobile)}</h3>${monthlyStatementTableHtml(s)}`).join('')
      : `<div class="empty-note">${currentLang === 'hi' ? 'कोई ledger activity नहीं मिली' : 'No ledger activity found'}</div>`;
  }
}

async function loadSalesSummary() {
  const from = document.getElementById('salesFromDate').value;
  const to = document.getElementById('salesToDate').value;
  const s = await callApi(window.api.reports.salesSummary(from, to));
  if (!s) return;
  document.getElementById('salesSummaryResult').innerHTML = `
    <div class="report-grid" style="margin-top:12px;">
      <div class="report-tile"><div class="num">${s.totalBills}</div><div class="label">${currentLang === 'hi' ? 'कुल Bills' : 'Total Bills'}</div></div>
      <div class="report-tile"><div class="num">${s.estimationBills}</div><div class="label">Estimation</div></div>
      <div class="report-tile"><div class="num">${s.gstBills}</div><div class="label">GST</div></div>
      <div class="report-tile"><div class="num">${fmtMoney(s.totalSalesValue)}</div><div class="label">${currentLang === 'hi' ? 'कुल Sales' : 'Total Sales'}</div></div>
      <div class="report-tile"><div class="num">${fmtMoney(s.cashCollected)}</div><div class="label">${currentLang === 'hi' ? 'Cash/UPI वसूला गया' : 'Cash/UPI Collected'}</div></div>
      <div class="report-tile"><div class="num">${fmtMoney(s.udhaarGiven)}</div><div class="label">${currentLang === 'hi' ? 'उधार दिया गया' : 'Udhaar Given'}</div></div>
      <div class="report-tile"><div class="num">${fmtMoney(s.totalGstCollected)}</div><div class="label">GST Collected</div></div>
      <div class="report-tile"><div class="num">${fmtMoney(s.totalMakingCollected)}</div><div class="label">Making Collected</div></div>
      <div class="report-tile"><div class="num">${fmtMoney(s.totalOldExchangeValue)}</div><div class="label">${currentLang === 'hi' ? 'Old Exchange' : 'Old Exchange'}</div></div>
    </div>`;
}
